import { useRef, useState } from "react";
import { Youtube, FileVideo, Plus, Upload } from "lucide-react";
import type { CreateProjectRequest } from "../types/api";
import { InfoBar, SelectorBar } from "./ui";

interface Props {
  onCreate: (payload: CreateProjectRequest) => Promise<void>;
  onUploadFile: (
    file: File,
    title?: string,
    onProgress?: (pct: number) => void
  ) => Promise<void>;
}

export function IngestPanel({ onCreate, onUploadFile }: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sourceType, setSourceType] = useState<"local" | "youtube">("local");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [useDiskPath, setUseDiskPath] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErr(null);
    setUploadPct(null);
    try {
      if (sourceType === "local" && !useDiskPath) {
        if (!selectedFile) {
          throw new Error("Choose or drop a local video file first.");
        }
        await onUploadFile(
          selectedFile,
          title.trim() ? title.trim() : undefined,
          (pct) => setUploadPct(pct)
        );
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
      } else {
        await onCreate({
          source_type: sourceType,
          source_url: sourceType === "youtube" ? sourceUrl : undefined,
          local_path: sourceType === "local" ? localPath : undefined,
          title: title.trim() ? title.trim() : undefined,
        });
        setSourceUrl("");
        setLocalPath("");
      }
      setTitle("");
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Ingest failed");
    } finally {
      setSubmitting(false);
      setUploadPct(null);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <SelectorBar
        size="sm"
        className="w-full grid grid-cols-2"
        value={sourceType}
        onChange={(id) => setSourceType(id as "local" | "youtube")}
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
          {!useDiskPath ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,.mp4,.mkv,.mov,.webm"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  setErr(null);
                }}
                className="hidden"
              />
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0] ?? null;
                  if (file) {
                    setSelectedFile(file);
                    setErr(null);
                  }
                }}
                style={{
                  borderColor: dragOver
                    ? "var(--accent-primary)"
                    : "var(--stroke-strong)",
                  backgroundColor: dragOver
                    ? "var(--accent-subtle)"
                    : "var(--control-bg)",
                }}
                className="cursor-pointer rounded-[8px] border-2 border-dashed p-3 text-center transition-colors duration-150 ease-[var(--ease-fluent)] hover:bg-[var(--control-hover)]"
              >
                <Upload
                  className="mx-auto mb-1 h-4 w-4"
                  style={{ color: "var(--accent-primary)" }}
                />
                {selectedFile ? (
                  <div className="text-xs">
                    <div className="truncate font-semibold text-[var(--text-primary)]">
                      {selectedFile.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB — click to change
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-secondary)]">
                    <span
                      className="font-semibold"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      Choose Video File
                    </span>{" "}
                    or drag &amp; drop here
                    <div className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                      MP4, MKV, MOV, WEBM
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <input
              type="text"
              required
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder="D:\Videos\stream_vod.mp4"
              className="w-full rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          )}

          <button
            type="button"
            onClick={() => setUseDiskPath((v) => !v)}
            className="text-[11px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)]"
          >
            {useDiskPath
              ? "Switch to File Upload button"
              : "Or paste existing disk path (no copy)"}
          </button>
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

      {uploadPct !== null && (
        <div className="space-y-1 text-[11px]">
          <div
            className="flex justify-between font-medium tabular-nums"
            style={{ color: "var(--accent-primary)" }}
          >
            <span>Uploading video...</span>
            <span>{uploadPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--control-bg)]">
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${uploadPct}%`,
                backgroundColor: "var(--accent-primary)",
              }}
            />
          </div>
        </div>
      )}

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
          ? uploadPct !== null
            ? `Uploading (${uploadPct}%)...`
            : "Starting Ingest..."
          : sourceType === "local" && !useDiskPath
            ? "Upload & Open Video"
            : "Ingest Video"}
      </button>
    </form>
  );
}
