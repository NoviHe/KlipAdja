import { useEffect, useRef } from "react";
import { Film, Scissors } from "lucide-react";
import type { Clip, Project } from "../types/api";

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
      <div className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-8 text-center">
        <Film className="mb-3 h-10 w-10 text-zinc-600" />
        <p className="text-sm font-medium text-zinc-300">No project selected</p>
        <p className="mt-1 max-w-sm text-xs text-zinc-500">
          Ingest a local MP4 or YouTube URL on the left, transcribe on GPU, and generate unlimited
          clips.
        </p>
      </div>
    );
  }

  const ready = project.status === "ready" && project.media_path.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">{project.title}</h2>
          <p className="text-xs text-zinc-400">
            {project.width > 0 ? `${project.width}×${project.height}` : "Dimensions unprobed"}
            {project.fps > 0 ? ` • ${project.fps} fps` : ""}
            {project.duration_sec > 0 ? ` • ${formatSec(project.duration_sec)}` : ""}
            {` • Status: ${project.status}`}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {activeClip && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-amber-200">
              <Scissors className="h-3 w-3" />
              {activeClip.title} ({activeClip.start_sec.toFixed(1)}s–{activeClip.end_sec.toFixed(1)}s)
            </span>
          )}
          <span className="font-mono text-amber-300">
            Playhead: {formatSec(currentTime)}
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black aspect-video flex items-center justify-center">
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
          <p className="text-xs text-zinc-400">
            {project.status === "error"
              ? "Ingest failed — check job log on the left."
              : "Ingesting media..."}
          </p>
        )}
      </div>
    </div>
  );
}
