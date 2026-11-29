import { useEffect, useState } from "react";
import { Cpu, Save, Scissors, Sparkles } from "lucide-react";
import type { Transcript } from "../types/api";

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
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Transcript (GPU Whisper)
          </h3>
          {activeTranscript && (
            <span className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
              {activeTranscript.segments.length} segments • {activeTranscript.language}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useGpu}
              onChange={(e) => setUseGpu(e.target.checked)}
              className="accent-amber-500"
            />
            <Cpu className="h-3.5 w-3.5 text-amber-400" />
            GPU
          </label>

          {models.length > 0 ? (
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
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
              className="w-36 rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
            />
          )}

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            title="Spoken language for Whisper transcription"
            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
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
            className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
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
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Save className="h-3.5 w-3.5" />
              Save Edits
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-[11px] text-zinc-400">
        <span>Click any word to seek • Double-click a word to fix ASR typos</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMarkStart(currentTime)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-zinc-200 hover:border-amber-500"
          >
            In: {markStart !== null ? fmtTime(markStart) : "--"}
          </button>
          <button
            type="button"
            onClick={() => setMarkEnd(currentTime)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-zinc-200 hover:border-amber-500"
          >
            Out: {markEnd !== null ? fmtTime(markEnd) : "--"}
          </button>
          <button
            type="button"
            disabled={markStart === null || markEnd === null || markEnd <= markStart}
            onClick={() => void handleCreateSelectionClip()}
            className="inline-flex items-center gap-1 rounded bg-sky-500 px-2 py-0.5 font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Scissors className="h-3 w-3" />
            + Clip from In/Out
          </button>
        </div>
      </div>

      {err && <p className="text-xs text-red-400">{err}</p>}

      {!activeTranscript ? (
        <p className="py-6 text-center text-xs text-zinc-500">
          No transcript yet. Place <code className="text-zinc-300">ffmpeg.exe</code> + GPU{" "}
          <code className="text-zinc-300">whisper-cli.exe</code> in{" "}
          <code className="text-zinc-300">bin/</code> and a GGML model in{" "}
          <code className="text-zinc-300">data/models/</code>, then click{" "}
          <strong>Transcribe (GPU)</strong>.
        </p>
      ) : (
        <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
          {activeTranscript.segments.map((seg, segIdx) => (
            <div
              key={seg.id}
              className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs leading-relaxed"
            >
              <button
                type="button"
                onClick={() => onSeek(seg.start)}
                className="mr-2 font-mono text-[11px] text-zinc-500 hover:text-amber-400"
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
                      className="mr-1 inline-block w-24 rounded border border-amber-500 bg-zinc-900 px-1 text-zinc-100 focus:outline-none"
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
                    className={`mr-1 inline-block cursor-pointer rounded px-0.5 transition-colors ${
                      isActive
                        ? "bg-amber-500/30 text-amber-200 font-semibold"
                        : "text-zinc-200 hover:bg-zinc-800"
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
    </section>
  );
}
