import { useState } from "react";
import { Film, FolderOpen, Play } from "lucide-react";
import { api } from "../api/client";

interface Props {
  projectId: string | null;
  activeClipId: string | null;
  selectedClipIds: string[];
  totalCount: number;
  nvencAvailable: boolean;
  activeRenderCount: number;
  onEnqueue: (clipIds?: string[] | null) => Promise<void>;
}

export function RenderQueuePanel({
  projectId,
  activeClipId,
  selectedClipIds,
  totalCount,
  nvencAvailable,
  activeRenderCount,
  onEnqueue,
}: Props) {
  const [enqueueing, setEnqueueing] = useState(false);

  const triggerEnqueue = async (ids?: string[] | null) => {
    if (enqueueing) return;
    setEnqueueing(true);
    try {
      await onEnqueue(ids);
    } finally {
      setEnqueueing(false);
    }
  };

  return (
    <section className="space-y-2.5 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[var(--text-primary)]">
          <Film
            className="h-4 w-4"
            style={{ color: "var(--status-success)" }}
          />
          <span>
            Export Queue {activeRenderCount > 0 ? `(${activeRenderCount} active)` : ""}
          </span>
        </div>
        <span
          style={{
            backgroundColor: nvencAvailable
              ? "var(--status-success-bg)"
              : "var(--control-bg)",
            color: nvencAvailable
              ? "var(--status-success)"
              : "var(--text-secondary)",
            borderColor: nvencAvailable
              ? "var(--status-success-border)"
              : "var(--stroke-default)",
          }}
          className="rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold"
        >
          {nvencAvailable ? "NVENC" : "x264"}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        <button
          type="button"
          disabled={!projectId || totalCount === 0 || enqueueing}
          onClick={() => void triggerEnqueue(null)}
          style={{
            backgroundColor: "var(--status-success)",
            color: "#09090b",
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-[4px] px-3 py-1.5 font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5" />
          Render All Clips ({totalCount})
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!projectId || !activeClipId || enqueueing}
            onClick={() => activeClipId && void triggerEnqueue([activeClipId])}
            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-40"
          >
            Render Active
          </button>
          <button
            type="button"
            disabled={!projectId || selectedClipIds.length === 0 || enqueueing}
            onClick={() => void triggerEnqueue(selectedClipIds)}
            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)] disabled:opacity-40"
          >
            Render Selected ({selectedClipIds.length})
          </button>
        </div>

        <button
          type="button"
          disabled={!projectId}
          onClick={() => projectId && void api.openFolder("renders", projectId)}
          className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--control-hover)] disabled:opacity-40"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Open Render Folder
        </button>
      </div>
    </section>
  );
}
