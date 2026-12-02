import { useState } from "react";
import { Youtube, FileVideo, FolderOpen, Plus } from "lucide-react";
import type { CreateProjectRequest } from "../types/api";
import { api } from "../api/client";
import { InfoBar, SelectorBar } from "./ui";

interface Props {
  onCreate: (payload: CreateProjectRequest) => Promise<void>;
  onUploadFile?: (
    file: File,
    title?: string,
    onProgress?: (pct: number) => void
  ) => Promise<void>;
}

export function IngestPanel({ onCreate }: Props) {
  const [sourceType, setSourceType] = useState<"local" | "youtube">("local");
  const [sourceUrl, setSourceUrl] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [title, setTitle] = useState("");
  const [picking, setPicking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleBrowseLocal = async () => {
    if (picking || submitting) return;
    setPicking(true);
    setErr(null);
    try {
      const res = await api.pickLocalVideo();
      if (res.path) {
        setLocalPath(res.path);
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to open file picker");
    } finally {
      setPicking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErr(null);
    try {
      if (sourceType === "local") {
        const trimmed = localPath.trim();
        if (!trimmed) {
          throw new Error("Choose a local video file or paste a disk path first.");
        }
        await onCreate({
          source_type: "local",
          local_path: trimmed,
          title: title.trim() ? title.trim() : undefined,
        });
        setLocalPath("");
      } else {
        await onCreate({
          source_type: "youtube",
          source_url: sourceUrl,
          title: title.trim() ? title.trim() : undefined,
        });
        setSourceUrl("");
      }
      setTitle("");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Ingest failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <SelectorBar
        size="sm"
        className="w-full grid grid-cols-2"
        value={sourceType}
        onChange={(id) => {
          setSourceType(id as "local" | "youtube");
          setErr(null);
        }}
        items={[
          {
            id: "local",
            label: "Local Video",
            icon: <FileVideo className="h-3.5 w-3.5" />,
          },
          {
            id: "youtube",
            label: "YouTube URL",
            icon: <Youtube className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {sourceType === "local" ? (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={picking || submitting}
            onClick={() => void handleBrowseLocal()}
            className="flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--control-hover)] disabled:opacity-50"
          >
            <FolderOpen
              className="h-3.5 w-3.5"
              style={{ color: "var(--accent-primary)" }}
            />
            <span>{picking ? "Opening Explorer..." : "Browse Local Video (No Copy)"}</span>
          </button>

          <input
            type="text"
            required
            value={localPath}
            onChange={(e) => {
              setLocalPath(e.target.value);
              setErr(null);
            }}
            placeholder="D:\Videos\stream_vod.mp4"
            className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <p className="text-[10px] text-[var(--text-tertiary)]">
            Video dibaca langsung dari folder asli tanpa disalin/dipindah ke direktori app.
          </p>
        </div>
      ) : (
        <input
          type="url"
          required
          value={sourceUrl}
          onChange={(e) => setSourceUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=..."
          className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
      )}

      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Optional title"
        className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
      />

      {err && (
        <InfoBar severity="error" onDismiss={() => setErr(null)}>
          {err}
        </InfoBar>
      )}

      <button
        type="submit"
        disabled={submitting}
        style={{
          backgroundColor: "var(--accent-primary)",
          color: "var(--accent-text)",
        }}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        <Plus className="h-3.5 w-3.5" />
        {submitting
          ? "Starting Ingest..."
          : sourceType === "local"
            ? "Open Video"
            : "Ingest Video"}
      </button>
    </form>
  );
}
