import { useEffect, useState } from "react";
import { Cpu, Save, Scissors, Sparkles } from "lucide-react";
import type { Transcript } from "../types/api";
import { InfoBar } from "./ui";

interface Props {
  projectReady: boolean;
  transcript: Transcript | null;
  currentTime: number;
  models: string[];
  defaultModel: string;
  transcribing: boolean;
  onStartTranscribe: (opts: { model: string; language: string; use_gpu: boolean }) => Promise<void>;
  onSaveTranscript: (next: Transcript) => Promise<void>;
  onSeek: (timeSec: number) => void;
  onCreateClipFromRange: (startSec: number, endSec: number, title: string) => Promise<void>;
}

const TRANSCRIPT_LANGUAGES: { code: string; label: string }[] = [
  { code: "id", label: "Bahasa Indonesia (ID)" },
  { code: "auto", label: "Auto Detect" },
  { code: "en", label: "English (EN)" },
  { code: "ms", label: "Bahasa Melayu (MS)" },
  { code: "jw", label: "Basa Jawa (JW)" },
  { code: "su", label: "Basa Sunda (SU)" },
  { code: "zh", label: "Chinese (ZH)" },
  { code: "ja", label: "Japanese (JA)" },
  { code: "ko", label: "Korean (KO)" },
  { code: "ar", label: "Arabic (AR)" },
  { code: "es", label: "Spanish (ES)" },
  { code: "fr", label: "French (FR)" },
  { code: "de", label: "German (DE)" },
  { code: "pt", label: "Portuguese (PT)" },
  { code: "ru", label: "Russian (RU)" },
  { code: "hi", label: "Hindi (HI)" },
  { code: "th", label: "Thai (TH)" },
  { code: "vi", label: "Vietnamese (VI)" },
  { code: "tl", label: "Tagalog (TL)" },
  { code: "tr", label: "Turkish (TR)" },
  { code: "nl", label: "Dutch (NL)" },
  { code: "it", label: "Italian (IT)" },
];

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

export function TranscriptEditor({
  projectReady,
  transcript,
  currentTime,
  models,
  defaultModel,
  transcribing,
  onStartTranscribe,
  onSaveTranscript,
  onSeek,
  onCreateClipFromRange,
}: Props) {
  const [useGpu, setUseGpu] = useState(true);
  const [language, setLanguage] = useState("id");
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [editingWord, setEditingWord] = useState<{ segIdx: number; wordIdx: number } | null>(null);
  const [draftText, setDraftText] = useState("");
  const [dirty, setDirty] = useState(false);
  const [localTranscript, setLocalTranscript] = useState<Transcript | null>(null);
  const [markStart, setMarkStart] = useState<number | null>(null);
  const [markEnd, setMarkEnd] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (models.length > 0) {
      if (models.includes(defaultModel)) {
        setSelectedModel(defaultModel);
      } else if (!models.includes(selectedModel)) {
        setSelectedModel(models[0]);
      }
    } else if (defaultModel) {
      setSelectedModel(defaultModel);
    }
  }, [defaultModel, models]);

  const activeTranscript = localTranscript ?? transcript;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || editingWord !== null) return;
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "i" || e.key === "I") {
        setMarkStart(currentTime);
      } else if (e.key === "o" || e.key === "O") {
        setMarkEnd(currentTime);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentTime, editingWord]);

  const handleTranscribe = async () => {
    if (starting || transcribing) return;
    setStarting(true);
    setErr(null);
    setLocalTranscript(null);
    setDirty(false);
    try {
      await onStartTranscribe({
        model: selectedModel || defaultModel,
        language,
        use_gpu: useGpu,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to start transcription");
    } finally {
      setStarting(false);
    }
  };

  const commitWordEdit = (segIdx: number, wordIdx: number) => {
    if (!activeTranscript) return;
    const trimmed = draftText.trim();
    if (!trimmed) {
      setEditingWord(null);
      return;
    }
    const next: Transcript = structuredClone(activeTranscript);
    next.segments[segIdx].words[wordIdx].word = trimmed;
    next.segments[segIdx].text = next.segments[segIdx].words.map((w) => w.word).join(" ");
    setLocalTranscript(next);
    setDirty(true);
    setEditingWord(null);
  };

  const handleSave = async () => {
    if (!localTranscript) return;
    setErr(null);
    try {
      await onSaveTranscript(localTranscript);
      setLocalTranscript(null);
      setDirty(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save transcript");
    }
  };

  const handleCreateSelectionClip = async () => {
    if (markStart === null || markEnd === null || markEnd <= markStart) return;
    setErr(null);
    try {
      await onCreateClipFromRange(markStart, markEnd, `Transcript Clip (${fmtTime(markStart)})`);
      setMarkStart(null);
      setMarkEnd(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create clip");
    }
  };

  return (
    <section className="flex flex-col overflow-hidden rounded-[8px] border border-[var(--stroke-default)] bg-[var(--card-bg)]">
      {/* Top Whisper CommandBar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Transcript (GPU Whisper)
          </h3>
          {activeTranscript && (
            <span className="rounded-[4px] border border-[var(--stroke-divider)] bg-[var(--control-bg)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
              {activeTranscript.segments.length} segments • {activeTranscript.language}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-1 text-[var(--text-primary)] hover:bg-[var(--control-hover)]">
            <input
              type="checkbox"
              checked={useGpu}
              onChange={(e) => setUseGpu(e.target.checked)}
              className="accent-amber-500"
            />
            <Cpu className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} />
            <span>GPU</span>
          </label>

          {models.length > 0 ? (
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              title="GGML model filename in data/models/"
              className="w-36 rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          )}

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            title="Spoken language for Whisper transcription"
            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--layer-default)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            {TRANSCRIPT_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!projectReady || transcribing || starting}
            onClick={() => void handleTranscribe()}
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "var(--accent-text)",
            }}
            className="rounded-[4px] px-3 py-1 font-semibold transition-opacity hover:opacity-90 disabled:opacity-45"
          >
            {transcribing || starting
              ? "Transcribing..."
              : useGpu
                ? "Transcribe (GPU)"
                : "Transcribe (CPU)"}
          </button>

          {dirty && (
            <button
              type="button"
              onClick={() => void handleSave()}
              style={{
                backgroundColor: "var(--status-success)",
                color: "#09090b",
              }}
              className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 font-semibold transition-opacity hover:opacity-90"
            >
              <Save className="h-3.5 w-3.5" />
              Save Edits
            </button>
          )}
        </div>
      </div>

      {/* In / Out Selection Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--stroke-divider)] bg-[var(--layer-alt)] px-3.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
        <span>
          Click any word to seek • Double-click to fix typos • Keys{" "}
          <kbd className="rounded-[3px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-1 font-mono text-[10px]">
            I
          </kbd>{" "}
          /{" "}
          <kbd className="rounded-[3px] border border-[var(--stroke-default)] bg-[var(--card-bg)] px-1 font-mono text-[10px]">
            O
          </kbd>{" "}
          for In / Out
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMarkStart(currentTime)}
            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-0.5 font-mono tabular-nums text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--control-hover)]"
          >
            In: {markStart !== null ? fmtTime(markStart) : "--"}
          </button>
          <button
            type="button"
            onClick={() => setMarkEnd(currentTime)}
            className="rounded-[4px] border border-[var(--stroke-default)] bg-[var(--control-bg)] px-2 py-0.5 font-mono tabular-nums text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--control-hover)]"
          >
            Out: {markEnd !== null ? fmtTime(markEnd) : "--"}
          </button>
          <button
            type="button"
            disabled={markStart === null || markEnd === null || markEnd <= markStart}
            onClick={() => void handleCreateSelectionClip()}
            style={{
              backgroundColor: "var(--status-info)",
              color: "#09090b",
            }}
            className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-0.5 font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Scissors className="h-3 w-3" />
            + Clip from In/Out
          </button>
        </div>
      </div>

      {err && (
        <div className="px-3.5 pt-2.5">
          <InfoBar severity="error" onDismiss={() => setErr(null)}>
            {err}
          </InfoBar>
        </div>
      )}

      {/* Transcript Body */}
      <div className="p-3.5">
        {!activeTranscript ? (
          <p className="py-8 text-center text-xs leading-relaxed text-[var(--text-secondary)]">
            No transcript yet. Place <code className="text-[var(--text-primary)]">ffmpeg.exe</code> +
            GPU <code className="text-[var(--text-primary)]">whisper-cli.exe</code> in{" "}
            <code className="text-[var(--text-primary)]">bin/</code> and a GGML model in{" "}
            <code className="text-[var(--text-primary)]">data/models/</code>, then click{" "}
            <strong className="text-[var(--text-primary)]">Transcribe (GPU)</strong>.
          </p>
        ) : (
          <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {activeTranscript.segments.map((seg, segIdx) => (
              <div
                key={seg.id}
                className="rounded-[6px] border border-[var(--stroke-divider)] bg-[var(--layer-default)] px-3 py-2 text-xs leading-relaxed"
              >
                <button
                  type="button"
                  onClick={() => onSeek(seg.start)}
                  className="mr-2 font-mono text-[11px] tabular-nums text-[var(--text-tertiary)] hover:text-[var(--accent-primary)]"
                >
                  [{fmtTime(seg.start)}]
                </button>
                {seg.words.map((w, wordIdx) => {
                  const isActive = currentTime >= w.start && currentTime <= w.end;
                  const isEditing =
                    editingWord?.segIdx === segIdx && editingWord?.wordIdx === wordIdx;

                  if (isEditing) {
                    return (
                      <input
                        key={`${seg.id}-${wordIdx}`}
                        autoFocus
                        value={draftText}
                        onChange={(e) => setDraftText(e.target.value)}
                        onBlur={() => commitWordEdit(segIdx, wordIdx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitWordEdit(segIdx, wordIdx);
                          if (e.key === "Escape") setEditingWord(null);
                        }}
                        className="mr-1 inline-block w-24 rounded-[4px] border border-[var(--accent-primary)] bg-[var(--card-bg)] px-1.5 text-[var(--text-primary)] focus:outline-none"
                      />
                    );
                  }

                  return (
                    <span
                      key={`${seg.id}-${wordIdx}`}
                      onClick={() => onSeek(w.start)}
                      onDoubleClick={() => {
                        setEditingWord({ segIdx, wordIdx });
                        setDraftText(w.word);
                      }}
                      style={
                        isActive
                          ? {
                              backgroundColor: "var(--accent-subtle)",
                              color: "var(--accent-primary)",
                              borderBottom: "2px solid var(--accent-primary)",
                            }
                          : undefined
                      }
                      className={`mr-1 inline-block cursor-pointer rounded-[3px] px-0.5 transition-colors duration-100 ${
                        isActive
                          ? "font-semibold"
                          : "text-[var(--text-primary)] hover:bg-[var(--control-hover)]"
                      }`}
                    >
                      {w.word}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
