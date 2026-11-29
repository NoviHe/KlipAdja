import { useState, useEffect, useRef } from "react";
import { X, FolderOpen, Save, Upload, PlugZap, CheckCircle2, AlertTriangle } from "lucide-react";
import type { AppSettings, SystemProbe, WatermarkConfig } from "../types/api";
import { api } from "../api/client";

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl my-auto">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Tool Paths, Whisper &amp; LLM Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-zinc-300 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-300">
              <FolderOpen className="h-3.5 w-3.5" />
              Portable Tool &amp; Model Folders
            </div>
            <p className="text-zinc-400">
              Binaries auto-resolve from <code className="text-zinc-200">{probe?.bin_dir ?? "bin/"}</code> or{" "}
              <code className="text-zinc-200">PATH</code>. GGML Whisper models live in{" "}
              <code className="text-zinc-200">{probe?.data_dir ?? "data"}\models</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                ["ffmpeg_path", "ffmpeg.exe Override"],
                ["ffprobe_path", "ffprobe.exe Override"],
                ["yt_dlp_path", "yt-dlp.exe Override"],
                ["whisper_cli_path", "whisper-cli.exe Override"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <span className="text-zinc-300 font-medium">{label}</span>
                <input
                  type="text"
                  value={form[key]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                  placeholder="Auto (bin/ or PATH)"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />
              </label>
            ))}

            <label className="block space-y-1">
              <span className="text-zinc-300 font-medium">Whisper GGML Model</span>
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
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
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
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              )}
            </label>

            <label className="block space-y-1">
              <span className="text-zinc-300 font-medium">Default Output FPS</span>
              <select
                value={form.default_fps}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, default_fps: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </label>
          </div>

          <div className="border-t border-zinc-800 pt-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-zinc-200">
                Highlight Discovery LLM (Optional)
              </span>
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
                  className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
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
                className="inline-flex items-center gap-1 rounded border border-sky-500/60 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
              >
                <PlugZap className="h-3.5 w-3.5" />
                {testingLlm ? "Testing..." : "Test BYOK / LLM"}
              </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-zinc-300 font-medium">Default Provider</span>
                <select
                  value={form.llm_provider}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_provider: e.target.value }));
                  }}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="heuristic">Offline Heuristic / Heatmap (Free)</option>
                  <option value="ollama">Local Ollama (OpenAI-compat)</option>
                  <option value="openai_compat">BYOK OpenAI-Compatible API</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-zinc-300 font-medium">LLM Model</span>
                <input
                  type="text"
                  value={form.llm_model}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_model: e.target.value }));
                  }}
                  placeholder="llama3.1:8b / gemini-3.8-flash"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1 sm:col-span-2">
                <span className="text-zinc-300 font-medium">LLM Base URL</span>
                <input
                  type="text"
                  value={form.llm_base_url}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_base_url: e.target.value }));
                  }}
                  placeholder="http://127.0.0.1:11434/v1"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1 sm:col-span-2">
                <span className="text-zinc-300 font-medium">API Key (leave blank for Ollama)</span>
                <input
                  type="password"
                  value={form.llm_api_key}
                  onChange={(e) => {
                    setLlmTestResult(null);
                    setForm((prev) => ({ ...prev, llm_api_key: e.target.value }));
                  }}
                  placeholder="sk-..."
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </label>
            </div>
            {llmTestResult && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                  llmTestResult.ok
                    ? "border-emerald-800/70 bg-emerald-950/50 text-emerald-300"
                    : "border-red-800/70 bg-red-950/50 text-red-300"
                }`}
              >
                {llmTestResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 break-words">
                  {llmTestResult.ok
                    ? `Connected (${llmTestResult.latency_ms}ms): ${llmTestResult.reply_preview ?? "OK"}`
                    : `Failed${llmTestResult.status_code ? ` (HTTP ${llmTestResult.status_code})` : ""}: ${llmTestResult.error ?? "Unknown error"}`}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-zinc-800 pt-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">Default Watermark (All New Clips)</span>
              <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wm.enabled}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      default_watermark: { ...wm, enabled: e.target.checked },
                    }))
                  }
                  className="accent-amber-500"
                />
                Enabled
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className="text-zinc-300 font-medium">Mode</span>
                <select
                  value={wm.kind}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      default_watermark: { ...wm, kind: e.target.value },
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="text">Text Handle</option>
                  <option value="image">Logo PNG</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-zinc-300 font-medium">Position</span>
                <select
                  value={wm.position}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      default_watermark: { ...wm, position: e.target.value },
                    }))
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="top_right">Top-Right</option>
                  <option value="top_left">Top-Left</option>
                  <option value="bottom_right">Bottom-Right</option>
                  <option value="bottom_left">Bottom-Left</option>
                  <option value="center">Center</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-zinc-300 font-medium">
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
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-zinc-100"
              />
            ) : (
              <div className="flex items-center justify-between gap-2">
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
                <span className="truncate text-zinc-400">
                  {wm.image_path || "No logo PNG uploaded yet"}
                </span>
                <button
                  type="button"
                  onClick={() => wmFileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload Logo
                </button>
              </div>
            )}
          </div>

          {err && <p className="text-red-400">{err}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-zinc-300 hover:bg-zinc-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
