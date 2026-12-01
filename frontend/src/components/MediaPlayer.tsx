import { useEffect, useRef } from "react";
import { Film, Scissors } from "lucide-react";
import type { Clip, Project } from "../types/api";
import { InfoBar } from "./ui";

interface Props {
  project: Project | null;
  activeClip: Clip | null;
  currentTime: number;
  seekRequest: { time: number; seq: number } | null;
  onTimeUpdate: (timeSec: number) => void;
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function MediaPlayer({
  project,
  activeClip,
  currentTime,
  seekRequest,
  onTimeUpdate,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!seekRequest || !videoRef.current) return;
    videoRef.current.currentTime = Math.max(0, seekRequest.time);
  }, [seekRequest]);

  useEffect(() => {
    if (!activeClip || !videoRef.current) return;
    videoRef.current.currentTime = Math.max(0, activeClip.start_sec);
    void videoRef.current.play().catch(() => undefined);
  }, [activeClip?.id]);

  if (!project) {
    return (
      <div className="flex min-h-[280px] flex-col items-center justify-center rounded-[8px] border border-dashed border-[var(--stroke-strong)] bg-[var(--layer-default)] p-8 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] text-[var(--text-tertiary)]">
          <Film className="h-5 w-5" />
        </div>
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          No project selected
        </p>
        <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
          Ingest a local MP4 or YouTube URL in the left panel, transcribe on GPU, and generate
          unlimited clips.
        </p>
      </div>
    );
  }

  const ready = project.status === "ready" && project.media_path.length > 0;

  return (
    <div className="flex flex-col gap-3">
      {/* Top Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-3.5 py-2.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {project.title}
          </h2>
          <p className="text-xs tabular-nums text-[var(--text-secondary)]">
            {project.width > 0 ? `${project.width}×${project.height}` : "Dimensions unprobed"}
            {project.fps > 0 ? ` • ${project.fps} fps` : ""}
            {project.duration_sec > 0 ? ` • ${formatSec(project.duration_sec)}` : ""}
            {` • Status: ${project.status}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {activeClip && (
            <span
              style={{
                backgroundColor: "var(--accent-subtle)",
                borderColor: "var(--accent-border)",
                color: "var(--accent-primary)",
              }}
              className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px] font-medium"
            >
              <Scissors className="h-3 w-3" />
              {activeClip.title} ({activeClip.start_sec.toFixed(1)}s–
              {activeClip.end_sec.toFixed(1)}s)
            </span>
          )}
          <span
            style={{ color: "var(--accent-primary)" }}
            className="rounded-[4px] border border-[var(--stroke-divider)] bg-[var(--control-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
          >
            Playhead: {formatSec(currentTime)}
          </span>
        </div>
      </div>

      {/* Cinema Video Frame */}
      <div className="flex aspect-video items-center justify-center overflow-hidden rounded-[8px] border border-[var(--stroke-default)] bg-black">
        {ready ? (
          <video
            key={project.id}
            ref={videoRef}
            src={`/api/projects/${project.id}/media`}
            controls
            preload="metadata"
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              onTimeUpdate(t);
              if (activeClip && t >= activeClip.end_sec && !e.currentTarget.paused) {
                e.currentTarget.currentTime = activeClip.start_sec;
              }
            }}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="max-w-md px-4">
            <InfoBar
              severity={project.status === "error" ? "error" : "info"}
              title={project.status === "error" ? "Ingest Failed" : "Preparing Media"}
            >
              {project.status === "error"
                ? "Ingest failed — check job log in Status Bar / Jobs Drawer."
                : "Ingesting media..."}
            </InfoBar>
          </div>
        )}
      </div>
    </div>
  );
}
