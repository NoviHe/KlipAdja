import type { RefObject } from "react";
import { AlertTriangle, CheckCircle2, Cpu, RefreshCw } from "lucide-react";
import type { SystemProbe, ToolStatus } from "../types/api";
import { AcrylicPopover } from "./ui";

interface Props {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLButtonElement | null>;
  probe: SystemProbe | null;
  probing: boolean;
  onRefreshProbe: () => void;
}

function ToolRow({ name, status }: { name: string; status?: ToolStatus }) {
  const ok = Boolean(status?.available);
  return (
    <div
      title={status?.path ? `${status.path} (${status.source ?? ""})` : `${name} not found`}
      className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--stroke-divider)] bg-[var(--control-bg)] px-2.5 py-1.5 text-xs"
    >
      <div className="flex min-w-0 items-center gap-2">
        {ok ? (
          <CheckCircle2
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: "var(--status-success)" }}
          />
        ) : (
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: "var(--status-warning)" }}
          />
        )}
        <span className="font-medium text-[var(--text-primary)]">{name}</span>
      </div>
      <span className="truncate text-[11px] text-[var(--text-secondary)]">
        {ok ? status?.source ?? "ready" : "missing"}
      </span>
    </div>
  );
}

export function HardwareFlyout({
  open,
  onClose,
  anchorRef,
  probe,
  probing,
  onRefreshProbe,
}: Props) {
  const gpuLabel = probe?.gpu.name
    ? `${probe.gpu.name}${probe.gpu.vram_mib ? ` (${Math.round(probe.gpu.vram_mib / 1024)} GB)` : ""}`
    : "No NVIDIA GPU detected";

  const faceModels = probe?.face_models ?? [];
  const hasOnnx = faceModels.length > 0;

  return (
    <AcrylicPopover
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      align="right"
      className="w-80 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[var(--text-primary)]">
          Hardware &amp; Tool Probe
        </div>
        <button
          type="button"
          onClick={onRefreshProbe}
          disabled={probing}
          className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${probing ? "animate-spin" : ""}`} />
          Probe
        </button>
      </div>

      <div className="rounded-[6px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-2.5 space-y-2">
        <div className="flex items-start gap-2 text-xs">
          <Cpu
            className="mt-0.5 h-4 w-4 shrink-0"
            style={{ color: "var(--accent-primary)" }}
          />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-[var(--text-primary)] break-words">
              {gpuLabel}
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {probe?.gpu.cuda_backend_present && (
                <span
                  style={{
                    backgroundColor: "var(--status-success-bg)",
                    color: "var(--status-success)",
                    borderColor: "var(--status-success-border)",
                  }}
                  className="rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold"
                >
                  CUDA
                </span>
              )}
              {probe?.gpu.nvenc_available && (
                <span
                  style={{
                    backgroundColor: "var(--status-success-bg)",
                    color: "var(--status-success)",
                    borderColor: "var(--status-success-border)",
                  }}
                  className="rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold"
                >
                  NVENC
                </span>
              )}
              {!probe?.gpu.cuda_backend_present && probe?.gpu.vulkan_dll_present && (
                <span
                  style={{
                    backgroundColor: "var(--status-info-bg)",
                    color: "var(--status-info)",
                    borderColor: "var(--status-info-border)",
                  }}
                  className="rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold"
                >
                  Vulkan
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <ToolRow name="ffmpeg" status={probe?.ffmpeg} />
        <ToolRow name="ffprobe" status={probe?.ffprobe} />
        <ToolRow name="yt-dlp" status={probe?.yt_dlp} />
        <ToolRow name="whisper-cli" status={probe?.whisper_cli} />
      </div>

      <div
        title={
          hasOnnx
            ? `AI Face Detection (ONNX): ${faceModels.join(", ")}`
            : "No ONNX face model in data/models — using heuristic fallback"
        }
        style={{
          backgroundColor: hasOnnx ? "var(--status-success-bg)" : "var(--status-warning-bg)",
          borderColor: hasOnnx ? "var(--status-success-border)" : "var(--status-warning-border)",
          color: hasOnnx ? "var(--status-success)" : "var(--status-warning)",
        }}
        className="flex items-center justify-between gap-2 rounded-[4px] border px-2.5 py-1.5 text-xs font-medium"
      >
        <div className="flex items-center gap-1.5">
          {hasOnnx ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5" />
          )}
          <span>{hasOnnx ? "AI Face" : "Face: Heuristic"}</span>
        </div>
        <span className="truncate text-[10px] opacity-85">
          {hasOnnx ? `${faceModels.length} ONNX` : "Fallback"}
        </span>
      </div>
    </AcrylicPopover>
  );
}
