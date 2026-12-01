import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

interface Props {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  defaultOpen?: boolean;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Expander({
  title,
  subtitle,
  icon,
  defaultOpen = true,
  headerAction,
  children,
  className = "",
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className={`rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)] ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[4px] py-0.5 text-left hover:text-[var(--text-primary)]"
        >
          {icon && (
            <span className="shrink-0 text-[var(--accent-primary)]">{icon}</span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
              {title}
            </div>
            {subtitle && (
              <div className="truncate text-[11px] text-[var(--text-secondary)]">
                {subtitle}
              </div>
            )}
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-150 ease-[var(--ease-fluent)] ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>

      {open && (
        <div className="border-t border-[var(--stroke-divider)] px-3 py-2.5">
          {children}
        </div>
      )}
    </div>
  );
}
