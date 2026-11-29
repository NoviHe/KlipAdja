import { useRef, useState } from "react";
import { Youtube, FileVideo, Plus, Upload } from "lucide-react";
import type { CreateProjectRequest } from "../types/api";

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
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          New Project Ingest
        </h2>
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-zinc-950 p-1 border border-zinc-800">
        <button
          type="button"
          onClick={() => setSourceType("local")}
          className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium ${
            sourceType === "local"
              ? "bg-amber-500 text-zinc-950"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <FileVideo className="h-3.5 w-3.5" />
          Local Video
        </button>
        <button
          type="button"
          onClick={() => setSourceType("youtube")}
          className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium ${
            sourceType === "youtube"
              ? "bg-amber-500 text-zinc-950"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Youtube className="h-3.5 w-3.5" />
          YouTube URL
        </button>
      </div>

      {sourceType === "local" ? (
        <div className="space-y-2">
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
                className={`cursor-pointer rounded-lg border-2 border-dashed p-3.5 text-center transition-colors ${
                  dragOver
                    ? "border-amber-400 bg-amber-500/10"
                    : "border-zinc-700 bg-zinc-950/70 hover:border-amber-500/70"
                }`}
              >
                <Upload className="mx-auto mb-1.5 h-5 w-5 text-amber-400" />
                {selectedFile ? (
                  <div className="text-xs">
                    <div className="truncate font-semibold text-zinc-100">
                      {selectedFile.name}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB — click to change
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-zinc-300">
                    <span className="font-semibold text-amber-300">Choose Video File</span> or
                    drag &amp; drop here
                    <div className="mt-0.5 text-[11px] text-zinc-500">MP4, MKV, MOV, WEBM</div>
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
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
            />
          )}

          <button
            type="button"
            onClick={() => setUseDiskPath((v) => !v)}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 underline"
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
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
        />
      )}

      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Optional title"
        className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
      />

      {uploadPct !== null && (
        <div className="space-y-1 text-[11px]">
          <div className="flex justify-between text-amber-300">
            <span>Uploading video...</span>
            <span>{uploadPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-amber-500 transition-all"
              style={{ width: `${uploadPct}%` }}
            />
          </div>
        </div>
      )}

      {err && <p className="text-xs text-red-400">{err}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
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
