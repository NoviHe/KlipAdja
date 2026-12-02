import { FolderKanban, FolderOpen, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { Project } from "../types/api";

interface Props {
  projects: Project[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => Promise<void> | void;
}

export function ProjectList({ projects, selectedId, onSelect, onDelete }: Props) {
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <FolderKanban className="h-3.5 w-3.5" />
          <span>Projects ({projects.length})</span>
        </div>
      </div>

      {projects.length === 0 ? (
        <p className="px-1 py-4 text-xs text-[var(--text-tertiary)]">
          No projects yet.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
          {projects.map((p) => {
            const active = p.id === selectedId;
            const statusColor =
              p.status === "ready"
                ? "var(--status-success)"
                : p.status === "error"
                  ? "var(--status-error)"
                  : "var(--status-warning)";

            return (
              <li
                key={p.id}
                onClick={() => onSelect(p.id)}
                className={`group relative flex cursor-pointer items-center justify-between gap-2 rounded-[6px] border px-2.5 py-2 text-xs transition-colors duration-150 ease-[var(--ease-fluent)] ${
                  active
                    ? "border-[var(--accent-border)] bg-[var(--card-bg)] text-[var(--text-primary)]"
                    : "border-transparent bg-transparent text-[var(--text-secondary)] hover:border-[var(--stroke-default)] hover:bg-[var(--control-bg)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 bottom-2 left-0.5 w-[3px] rounded-full"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  />
                )}

                <div className="min-w-0 flex-1 pl-1.5">
                  <div className="truncate font-medium text-[var(--text-primary)]">
                    {p.title}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                    <span
                      className="inline-block h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: statusColor }}
                    />
                    <span className="truncate">
                      {p.source_type} • {p.status}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    title="Open render folder"
                    aria-label={`Open render folder for ${p.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void api.openFolder("renders", p.id);
                    }}
                    className="rounded-[4px] p-1 text-[var(--text-tertiary)] opacity-75 transition-colors hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete project"
                    aria-label={`Delete ${p.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDelete(p.id);
                    }}
                    className="rounded-[4px] p-1 text-[var(--text-tertiary)] opacity-75 transition-colors hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error)] group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
