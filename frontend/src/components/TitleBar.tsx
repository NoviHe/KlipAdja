import { useRef, useState } from "react";
import {
  ChevronRight,
  Clapperboard,
  Cpu,
  FileText,
  Moon,
  PlusCircle,
  Settings,
  Sun,
} from "lucide-react";
import type { Project, SystemProbe } from "../types/api";
import { SelectorBar } from "./ui";
import { HardwareFlyout } from "./HardwareFlyout";

interface Props {
  probe: SystemProbe | null;
  probing: boolean;
  activeProject: Project | null;
  hasActiveClip: boolean;
  centerTab: "source" | "studio";
  onChangeTab: (tab: "source" | "studio") => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onRefreshProbe: () => void;
  onOpenSettings: () => void;
  onNewSession: () => void;
}

export function TitleBar({
  probe,
  probing,
  activeProject,
  hasActiveClip,
  centerTab,
  onChangeTab,
  theme,
  onToggleTheme,
  onRefreshProbe,
  onOpenSettings,
  onNewSession,
}: Props) {
  const [hwOpen, setHwOpen] = useState(false);
  const hwBtnRef = useRef<HTMLButtonElement | null>(null);

  const allCoreToolsOk = Boolean(
    probe?.ffmpeg.available &&
      probe?.ffprobe.available &&
      probe?.yt_dlp.available &&
      probe?.whisper_cli.available
  );

  return (
    <header className="relative z-30 flex min-h-[44px] flex-wrap items-center justify-between gap-3 border-b border-[var(--stroke-divider)] bg-[var(--layer-default)] px-3.5 py-1.5">
      {/* Left: Brand + Breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          title="KlipAdja — Rust + CUDA Studio"
          className="flex items-center gap-2 shrink-0"
        >
          <svg
            viewBox="0 0 256 256"
            className="h-6 w-6 shrink-0"
            aria-hidden="true"
          >
            <path
              fill="#18181B"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="6"
              d="M 56 16 H 200 A 40 40 0 0 1 240 56 V 168 L 198.4 240 H 56 A 40 40 0 0 1 16 200 V 56 A 40 40 0 0 1 56 16 Z"
            />
            <path
              fill="#FAFAFA"
              d="M 128 58 L 191.5 168 H 157 L 128 117.8 L 99 168 H 64.5 Z"
            />
            <path
              fill="#F59E0B"
              d="M 112 152 L 151.8 175 L 112 198 Z"
            />
          </svg>
          <span className="text-xs font-bold tracking-tight text-[var(--text-primary)]">
            KlipAdja
          </span>
        </div>

        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />

        <span
          title={activeProject?.title ?? "Workspace"}
          className="max-w-[200px] truncate text-xs font-medium text-[var(--text-secondary)]"
        >
          {activeProject ? activeProject.title : "Workspace"}
        </span>
      </div>

      {/* Center: Workspace SelectorBar */}
      <SelectorBar
        size="sm"
        value={centerTab}
        onChange={(id) => onChangeTab(id as "source" | "studio")}
        items={[
          {
            id: "source",
            label: "Source & Transcript",
            icon: <FileText className="h-3.5 w-3.5" />,
          },
          {
            id: "studio",
            label: "Pre-Render Studio (9:16)",
            icon: <Clapperboard className="h-3.5 w-3.5" />,
            disabled: !activeProject || !hasActiveClip,
            title:
              !activeProject || !hasActiveClip
                ? "Select a project and clip first"
                : "Open 9:16 Pre-Render Studio",
          },
        ]}
      />

      {/* Right: Commands & Hardware Health */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onNewSession}
          title="Clear current workspace view to start a new video session"
          style={{
            backgroundColor: "var(--accent-subtle)",
            borderColor: "var(--accent-border)",
            color: "var(--accent-primary)",
          }}
          className="inline-flex items-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-xs font-semibold hover:opacity-90"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          New Session
        </button>

        <div className="relative">
          <button
            ref={hwBtnRef}
            type="button"
            onClick={() => setHwOpen((v) => !v)}
            aria-expanded={hwOpen}
            title="Hardware & tool diagnostics"
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor: allCoreToolsOk
                  ? "var(--status-success)"
                  : "var(--status-warning)",
              }}
            />
            <Cpu className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
            <span className="hidden sm:inline">Hardware</span>
          </button>

          <HardwareFlyout
            open={hwOpen}
            onClose={() => setHwOpen(false)}
            anchorRef={hwBtnRef}
            probe={probe}
            probing={probing}
            onRefreshProbe={onRefreshProbe}
          />
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
        >
          {theme === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
        >
          <Settings className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
          <span className="hidden sm:inline">Settings</span>
        </button>
      </div>
    </header>
  );
}
