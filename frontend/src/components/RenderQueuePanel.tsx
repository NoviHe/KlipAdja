import { useState } from "react";
import { Film, Play } from "lucide-react";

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
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-zinc-200">
          <Film className="h-4 w-4 text-emerald-400" />
          Export Queue {activeRenderCount > 0 ? `(${activeRenderCount} active)` : ""}
        </div>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            nvencAvailable
              ? "bg-emerald-500/15 text-emerald-300"
              : "bg-zinc-800 text-zinc-400"
          }`}
        >
          {nvencAvailable ? "NVENC" : "x264"}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        <button
          type="button"
          disabled={!projectId || totalCount === 0 || enqueueing}
          onClick={() => void triggerEnqueue(null)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5" />
          Render All Clips ({totalCount})
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!projectId || !activeClipId || enqueueing}
            onClick={() => activeClipId && void triggerEnqueue([activeClipId])}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
          >
            Render Active
          </button>
          <button
            type="button"
            disabled={!projectId || selectedClipIds.length === 0 || enqueueing}
            onClick={() => void triggerEnqueue(selectedClipIds)}
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
          >
            Render Selected ({selectedClipIds.length})
          </button>
        </div>
      </div>
    </section>
  );
}
