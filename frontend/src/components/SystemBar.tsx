import { Cpu, RefreshCw, Settings, CheckCircle2, AlertTriangle, PlusCircle } from "lucide-react";
import type { SystemProbe, ToolStatus } from "../types/api";

interface Props {
  probe: SystemProbe | null;
  probing: boolean;
  onRefreshProbe: () => void;
  onOpenSettings: () => void;
  onNewSession: () => void;
}

function ToolBadge({ name, status }: { name: string; status?: ToolStatus }) {
  const ok = Boolean(status?.available);
  return (
    <span
      title={status?.path ? `${status.path} (${status.source ?? ""})` : `${name} not found`}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border ${
        ok
          ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
          : "bg-amber-950/50 text-amber-300 border-amber-800/70"
      }`}
    >
      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
      {name}
    </span>
  );
}

export function SystemBar({
  probe,
  probing,
  onRefreshProbe,
  onOpenSettings,
  onNewSession,
}: Props) {
  const gpuLabel = probe?.gpu.name
    ? `${probe.gpu.name}${probe.gpu.vram_mib ? ` (${Math.round(probe.gpu.vram_mib / 1024)} GB)` : ""}`
    : "No NVIDIA GPU detected";

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/90 px-4 py-2.5">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-amber-500 text-zinc-950 font-black flex items-center justify-center text-sm">
            K
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-zinc-100 leading-none">
              KlipAdja
            </h1>
            <p className="text-[11px] text-zinc-400">Rust + CUDA Studio</p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs text-zinc-200">
          <Cpu className="h-3.5 w-3.5 text-amber-400" />
          {gpuLabel}
          {probe?.gpu.cuda_backend_present && (
            <span className="ml-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              CUDA
            </span>
          )}
          {probe?.gpu.nvenc_available && (
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              NVENC
            </span>
          )}
          {!probe?.gpu.cuda_backend_present && probe?.gpu.vulkan_dll_present && (
            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
              Vulkan
            </span>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ToolBadge name="ffmpeg" status={probe?.ffmpeg} />
        <ToolBadge name="ffprobe" status={probe?.ffprobe} />
        <ToolBadge name="yt-dlp" status={probe?.yt_dlp} />
        <ToolBadge name="whisper-cli" status={probe?.whisper_cli} />
        {(() => {
          const faceModels = probe?.face_models ?? [];
          const hasOnnx = faceModels.length > 0;
          return (
            <span
              title={
                hasOnnx
                  ? `AI Face Detection (ONNX): ${faceModels.join(", ")}`
                  : "No ONNX face model in data/models — using heuristic fallback"
              }
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border ${
                hasOnnx
                  ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/70"
                  : "bg-amber-950/50 text-amber-300 border-amber-800/70"
              }`}
            >
              {hasOnnx ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {hasOnnx ? "AI Face" : "Face: Heuristic"}
            </span>
          );
        })()}

        <button
          type="button"
          onClick={onNewSession}
          title="Clear current workspace view to start a new video session"
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          New Session
        </button>

        <button
          type="button"
          onClick={onRefreshProbe}
          disabled={probing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${probing ? "animate-spin" : ""}`} />
          Probe
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
        >
          <Settings className="h-3.5 w-3.5" />
          Settings
        </button>
      </div>
    </header>
  );
}
