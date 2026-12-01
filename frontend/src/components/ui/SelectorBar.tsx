import type { ReactNode } from "react";

export interface SelectorBarItem {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
  disabled?: boolean;
  title?: string;
}

interface Props {
  items: SelectorBarItem[];
  value: string;
  onChange: (id: string) => void;
  size?: "sm" | "md";
  className?: string;
}

export function SelectorBar({
  items,
  value,
  onChange,
  size = "md",
  className = "",
}: Props) {
  return (
    <div
      role="tablist"
      className={`inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] p-0.5 ${className}`}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            title={item.title}
            onClick={() => onChange(item.id)}
            className={`relative inline-flex min-w-0 items-center justify-center rounded-[4px] font-medium transition-colors duration-150 ease-[var(--ease-fluent)] disabled:pointer-events-none disabled:opacity-40 ${
              size === "sm" ? "gap-1 px-2 py-1 text-[11px]" : "gap-1.5 px-3 py-1.5 text-xs"
            } ${
              active
                ? "bg-[var(--card-bg)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            {item.icon && <span className="shrink-0">{item.icon}</span>}
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`shrink-0 rounded-[3px] font-semibold tabular-nums ${
                  size === "sm" ? "px-1 py-0 text-[9px]" : "px-1.5 py-0.2 text-[10px]"
                } ${
                  active
                    ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)]"
                    : "bg-[var(--control-hover)] text-[var(--text-secondary)]"
                }`}
              >
                {item.badge}
              </span>
            )}
            {active && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2 bottom-0 left-2 h-[2px] rounded-full bg-[var(--accent-primary)]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
