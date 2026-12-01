import type { ReactNode } from "react";

interface Props {
  icon?: ReactNode;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}

export function SettingsCard({
  icon,
  title,
  description,
  children,
  className = "",
}: Props) {
  return (
    <div
      className={`flex min-h-[52px] flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-4 py-3 ${className}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] bg-[var(--control-bg)] text-[var(--text-secondary)]">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--text-primary)]">{title}</div>
          {description && (
            <div className="text-[11px] text-[var(--text-secondary)]">{description}</div>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
