import { useEffect } from "react";
import { Activity, Download, Trash2, X, XCircle } from "lucide-react";
import type { Job } from "../types/api";
import { api } from "../api/client";

interface Props {
  open: boolean;
  jobs: Job[];
  onClose: () => void;
  onClearJobs: (jobType?: string | null) => Promise<void> | void;
  onCancelJob: (jobId: string) => Promise<void> | void;
}

export function JobsDrawer({
  open,
  jobs,
  onClose,
  onClearJobs,
  onCancelJob,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasFinished = jobs.some(
    (j) => j.status !== "queued" && j.status !== "running"
  );

  const sortedJobs = [...jobs].sort((a, b) => {
    const rank = (s: string) => (s === "running" ? 0 : s === "queued" ? 1 : 2);
    const rd = rank(a.status) - rank(b.status);
    if (rd !== 0) return rd;
    return b.updated_at.localeCompare(a.updated_at);
  });

  return (
    <aside
      role="dialog"
      aria-label="Recent Jobs"
      className="fixed right-3 bottom-9 z-40 flex max-h-[68vh] w-[380px] max-w-[calc(100vw-24px)] flex-col rounded-[8px] border border-[var(--stroke-strong)] bg-[var(--acrylic-bg)] shadow-2xl backdrop-blur-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--stroke-divider)] px-3.5 py-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
          <Activity
            className="h-3.5 w-3.5"
            style={{ color: "var(--accent-primary)" }}
          />
          <span>Recent Jobs {jobs.length > 0 ? `(${jobs.length})` : ""}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {hasFinished && (
            <button
              type="button"
              onClick={() => void onClearJobs(null)}
              title="Clear finished recent jobs"
              className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Jobs Drawer"
            className="rounded-[4px] p-1 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {sortedJobs.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--text-tertiary)]">
            No jobs recorded yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {sortedJobs.map((j) => {
              const pct = Math.round(j.progress * 100);
              const isActiveRender =
                j.type === "render" &&
                (j.status === "queued" || j.status === "running");
              const isDoneRender =
                j.type === "render" && j.status === "done" && Boolean(j.clip_id);

              const statusColor =
                j.status === "error"
                  ? "var(--status-error)"
                  : j.status === "done"
                    ? "var(--status-success)"
                    : j.status === "cancelled"
                      ? "var(--text-tertiary)"
                      : "var(--accent-primary)";

              return (
                <li
                  key={j.id}
                  className="space-y-1.5 rounded-[6px] border border-[var(--stroke-default)] bg-[var(--card-bg)] p-2.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 font-medium">
                    <span className="uppercase text-[var(--text-primary)]">
                      {j.type}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className="tabular-nums font-semibold"
                        style={{ color: statusColor }}
                      >
                        {j.status} ({pct}%)
                      </span>
                      {isActiveRender && (
                        <button
                          type="button"
                          title="Cancel render"
                          onClick={() => void onCancelJob(j.id)}
                          className="rounded-[3px] p-0.5 text-[var(--text-secondary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error)]"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isDoneRender && j.clip_id && (
                        <a
                          href={api.renderFileUrl(j.clip_id)}
                          download
                          title="Download rendered MP4"
                          style={{ color: "var(--status-success)" }}
                          className="rounded-[3px] p-0.5 hover:opacity-80"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control-bg)]">
                    <div
                      className="h-full transition-all duration-150"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: statusColor,
                      }}
                    />
                  </div>

                  {(j.error || j.message) && (
                    <p
                      className="break-words text-[11px]"
                      style={{
                        color: j.error
                          ? "var(--status-error)"
                          : "var(--text-secondary)",
                      }}
                    >
                      {j.error ?? j.message}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
