import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

export type InfoBarSeverity = "info" | "success" | "warning" | "error";

interface Props {
  severity?: InfoBarSeverity;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const SEVERITY_STYLES: Record<
  InfoBarSeverity,
  { bg: string; border: string; text: string; Icon: typeof Info }
> = {
  info: {
    bg: "var(--status-info-bg)",
    border: "var(--status-info-border)",
    text: "var(--status-info)",
    Icon: Info,
  },
  success: {
    bg: "var(--status-success-bg)",
    border: "var(--status-success-border)",
    text: "var(--status-success)",
    Icon: CheckCircle2,
  },
  warning: {
    bg: "var(--status-warning-bg)",
    border: "var(--status-warning-border)",
    text: "var(--status-warning)",
    Icon: AlertTriangle,
  },
  error: {
    bg: "var(--status-error-bg)",
    border: "var(--status-error-border)",
    text: "var(--status-error)",
    Icon: AlertCircle,
  },
};

export function InfoBar({
  severity = "info",
  title,
  children,
  action,
  onDismiss,
  className = "",
}: Props) {
  const cfg = SEVERITY_STYLES[severity];
  const { Icon } = cfg;

  return (
    <div
      role={severity === "error" ? "alert" : "status"}
      style={{
        backgroundColor: cfg.bg,
        borderColor: cfg.border,
      }}
      className={`flex items-start gap-2.5 rounded-[8px] border px-3 py-2.5 text-xs ${className}`}
    >
      <Icon
        className="mt-0.5 h-4 w-4 shrink-0"
        style={{ color: cfg.text }}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 space-y-0.5 text-[var(--text-primary)]">
        {title && <div className="font-semibold">{title}</div>}
        <div className="text-[var(--text-secondary)] leading-relaxed">{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="rounded-[4px] p-1 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
