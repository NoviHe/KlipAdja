import { Activity, Cpu, Film, FolderKanban } from "lucide-react";
import type { Job, SystemProbe } from "../types/api";

interface Props {
  probe: SystemProbe | null;
  jobs: Job[];
  projectCount: number;
  clipCount: number;
  onClickJobs?: () => void;
}

export function StatusBar({
  probe,
  jobs,
  projectCount,
  clipCount,
  onClickJobs,
}: Props) {
  const activeJobs = jobs.filter(
    (j) => j.status === "running" || j.status === "queued"
  );
  const topJob =
    activeJobs.find((j) => j.status === "running") ?? activeJobs[0] ?? null;

  const encoderLabel = probe?.gpu.nvenc_available
    ? "NVENC Ready"
    : probe?.gpu.cuda_backend_present
      ? "CUDA Ready"
      : "x264 Fallback";

  const gpuShort = probe?.gpu.name
    ? probe.gpu.name.replace("NVIDIA GeForce ", "")
    : "CPU";

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between gap-3 border-t border-[var(--stroke-divider)] bg-[var(--layer-alt)] px-3.5 text-[11px] text-[var(--text-secondary)]">
      {/* Left: GPU & Encoder */}
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Cpu className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
          <span className="truncate font-medium text-[var(--text-primary)]">
            {gpuShort}
          </span>
        </span>
        <span
          style={{
            backgroundColor: probe?.gpu.nvenc_available
              ? "var(--status-success-bg)"
              : "var(--control-bg)",
            color: probe?.gpu.nvenc_available
              ? "var(--status-success)"
              : "var(--text-secondary)",
          }}
          className="rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold"
        >
          {encoderLabel}
        </span>
      </div>

      {/* Center: Active Job Ticker */}
      <div className="hidden md:flex min-w-0 flex-1 items-center justify-center gap-2">
        {topJob ? (
          <div className="flex items-center gap-2">
            <Activity
              className="h-3 w-3 animate-pulse"
              style={{ color: "var(--accent-primary)" }}
            />
            <span className="uppercase font-semibold text-[var(--text-primary)]">
              {topJob.type}
            </span>
            <span className="tabular-nums text-[var(--text-secondary)]">
              {Math.round(topJob.progress * 100)}%
            </span>
            <div className="h-1 w-24 overflow-hidden rounded-full bg-[var(--control-bg)]">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.round(topJob.progress * 100)}%`,
                  backgroundColor: "var(--accent-primary)",
                }}
              />
            </div>
            {activeJobs.length > 1 && (
              <span className="text-[10px] text-[var(--text-tertiary)]">
                +{activeJobs.length - 1} queued
              </span>
            )}
          </div>
        ) : (
          <span className="text-[var(--text-tertiary)]">Studio idle</span>
        )}
      </div>

      {/* Right: Counters & Jobs Trigger */}
      <div className="flex items-center gap-3 tabular-nums">
        <span className="inline-flex items-center gap-1">
          <FolderKanban className="h-3 w-3" />
          {projectCount}
        </span>
        <span className="inline-flex items-center gap-1">
          <Film className="h-3 w-3" />
          {clipCount}
        </span>
        <button
          type="button"
          onClick={onClickJobs}
          className="inline-flex items-center gap-1 rounded-[3px] px-1.5 py-0.5 text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
        >
          <Activity className="h-3 w-3 text-[var(--accent-primary)]" />
          <span>Jobs ({jobs.length})</span>
        </button>
      </div>
    </footer>
  );
}
