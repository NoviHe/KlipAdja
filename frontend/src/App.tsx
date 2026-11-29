import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, FolderKanban, Activity, Clapperboard, FileText, Download, XCircle } from "lucide-react";
import { api, connectJobsWebSocket } from "./api/client";
import { applyJobEvent, dedupeJobs, upsertJobs } from "./utils/jobs";
import type {
  AppSettings,
  CaptionConfig,
  CaptionPreset,
  Clip,
  CreateProjectRequest,
  HighlightOptions,
  Job,
  JobEvent,
  LayoutConfig,
  LayoutPreset,
  Project,
  SystemProbe,
  Transcript,
} from "./types/api";
import { SystemBar } from "./components/SystemBar";
import { SettingsModal } from "./components/SettingsModal";
import { IngestPanel } from "./components/IngestPanel";
import { MediaPlayer } from "./components/MediaPlayer";
import { TranscriptEditor } from "./components/TranscriptEditor";
import { ClipList } from "./components/ClipList";
import { StudioPlayer } from "./components/StudioPlayer";
import { DualCropEditor } from "./components/DualCropEditor";
import { CaptionStylePanel } from "./components/CaptionStylePanel";
import { WatermarkPanel } from "./components/WatermarkPanel";
import { RenderQueuePanel } from "./components/RenderQueuePanel";

export function App() {
  const [probe, setProbe] = useState<SystemProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [settings, setSettings] = useState<AppSettings>({
    ffmpeg_path: "",
    ffprobe_path: "",
    yt_dlp_path: "",
    whisper_cli_path: "",
    whisper_model: "ggml-medium.bin",
    default_fps: 30,
    llm_provider: "heuristic",
    llm_base_url: "http://127.0.0.1:11434/v1",
    llm_model: "llama3.1:8b",
    llm_api_key: "",
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [centerTab, setCenterTab] = useState<"source" | "studio">("source");
  const [layoutPresets, setLayoutPresets] = useState<LayoutPreset[]>([]);
  const [captionPresets, setCaptionPresets] = useState<CaptionPreset[]>([]);
  const [studioVideoEl, setStudioVideoEl] = useState<HTMLVideoElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ time: number; seq: number } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const patchTimerRef = useRef<number | undefined>(undefined);
  const selectedIdRef = useRef<string | null>(selectedId);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const refreshProbe = useCallback(async () => {
    setProbing(true);
    try {
      const p = await api.getProbe();
      setProbe(p);
    } catch {
      // ignore transient error
    } finally {
      setProbing(false);
    }
  }, []);

  const loadProjectData = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setTranscript(null);
      setClips([]);
      setActiveClipId(null);
      setSelectedClipIds([]);
      return;
    }
    try {
      const detail = await api.getProject(projectId);
      setClips(detail.clips);
      setActiveClipId((prev) =>
        prev && detail.clips.some((c) => c.id === prev) ? prev : detail.clips[0]?.id ?? null
      );
      setSelectedClipIds([]);
    } catch {
      setClips([]);
    }
    try {
      const tr = await api.getTranscript(projectId);
      setTranscript(tr);
    } catch {
      setTranscript(null);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [projList, jobList, cfg, lPresets, cPresets] = await Promise.all([
        api.listProjects(),
        api.listJobs(),
        api.getSettings(),
        api.listLayoutPresets(),
        api.listCaptionPresets(),
      ]);
      setProjects(projList);
      setJobs(dedupeJobs(jobList));
      setSettings(cfg);
      setLayoutPresets(lPresets);
      setCaptionPresets(cPresets);
      setSelectedId((prev) => prev ?? projList[0]?.id ?? null);
    } catch {
      // handled in UI state
    }
  }, []);

  useEffect(() => {
    void refreshProbe();
    void refreshAll();
  }, [refreshProbe, refreshAll]);

  useEffect(() => {
    void loadProjectData(selectedId);
  }, [selectedId, loadProjectData]);

  useEffect(() => {
    return connectJobsWebSocket((ev: JobEvent) => {
      setJobs((prev) => applyJobEvent(prev, ev));

      const currentSelectedId = selectedIdRef.current;
      if (ev.type === "render" && ev.project_id === currentSelectedId) {
        void api.listClips(ev.project_id).then(setClips).catch(() => undefined);
      }

      if (ev.status === "done" || ev.status === "error") {
        void api.listProjects().then(setProjects).catch(() => undefined);
        if (ev.project_id === currentSelectedId && ev.status === "done") {
          if (ev.type === "transcribe") {
            void api.getTranscript(ev.project_id).then(setTranscript).catch(() => undefined);
          } else if (ev.type === "highlights") {
            void api
              .listClips(ev.project_id)
              .then((list) => {
                setClips(list);
                if (list.length > 0) {
                  setActiveClipId((prev) => prev ?? list[0].id);
                }
              })
              .catch(() => undefined);
          }
        }
      }
    });
  }, []);

  const handleCreateProject = async (payload: CreateProjectRequest) => {
    const res = await api.createProject(payload);
    setProjects((prev) =>
      prev.some((p) => p.id === res.project.id) ? prev : [res.project, ...prev]
    );
    setJobs((prev) => upsertJobs(prev, [res.job], { fromHttpSeed: true }));
    setSelectedId(res.project.id);
    setTranscript(null);
    setClips([]);
    setActiveClipId(null);
    setCenterTab("source");
  };

  const handleUploadProjectFile = async (
    file: File,
    title?: string,
    onProgress?: (pct: number) => void
  ) => {
    const res = await api.uploadProjectFile(file, title, onProgress);
    setProjects((prev) =>
      prev.some((p) => p.id === res.project.id) ? prev : [res.project, ...prev]
    );
    setJobs((prev) => upsertJobs(prev, [res.job], { fromHttpSeed: true }));
    setSelectedId(res.project.id);
    setTranscript(null);
    setClips([]);
    setActiveClipId(null);
    setCenterTab("source");
  };

  const handleDeleteProject = async (id: string) => {
    await api.deleteProject(id);
    setJobs((prev) => prev.filter((j) => j.project_id !== id));
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await api.saveSettings(next);
    setSettings(saved);
    await refreshProbe();
  };

  const handleStartTranscribe = async (opts: {
    model: string;
    language: string;
    use_gpu: boolean;
  }) => {
    if (!selectedId) return;
    const { job } = await api.startTranscribe(selectedId, opts);
    setJobs((prev) => upsertJobs(prev, [job], { fromHttpSeed: true }));
  };

  const handleSaveTranscript = async (next: Transcript) => {
    if (!selectedId) return;
    const saved = await api.saveTranscript(selectedId, next);
    setTranscript(saved);
  };

  const handleFindHighlights = async (opts: HighlightOptions) => {
    if (!selectedId) return;
    const { job } = await api.startHighlights(selectedId, opts);
    setJobs((prev) => upsertJobs(prev, [job], { fromHttpSeed: true }));
  };

  const handleCreateManualClip = async (
    startSec: number,
    endSec: number,
    title?: string
  ) => {
    if (!selectedId) return;
    const created = await api.createClip(selectedId, {
      start_sec: startSec,
      end_sec: endSec,
      title,
    });
    setClips((prev) => [...prev, created]);
    setActiveClipId(created.id);
  };

  const handleUpdateClip = async (
    clipId: string,
    patch: {
      title?: string;
      description?: string;
      start_sec?: number;
      end_sec?: number;
      layout_config?: LayoutConfig;
      caption_config?: CaptionConfig;
    }
  ) => {
    const updated = await api.updateClip(clipId, patch);
    setClips((prev) => prev.map((c) => (c.id === clipId ? updated : c)));
  };

  const queueDebouncedClipPatch = (
    clipId: string,
    patch: { layout_config?: LayoutConfig; caption_config?: CaptionConfig }
  ) => {
    setClips((prev) =>
      prev.map((c) =>
        c.id === clipId
          ? {
              ...c,
              layout_config: patch.layout_config ?? c.layout_config,
              caption_config: patch.caption_config ?? c.caption_config,
            }
          : c
      )
    );
    if (patchTimerRef.current !== undefined) {
      window.clearTimeout(patchTimerRef.current);
    }
    patchTimerRef.current = window.setTimeout(() => {
      void api.updateClip(clipId, patch).catch(() => undefined);
    }, 300);
  };

  const handleDeleteClip = async (clipId: string) => {
    await api.deleteClip(clipId);
    setClips((prev) => prev.filter((c) => c.id !== clipId));
    setSelectedClipIds((prev) => prev.filter((id) => id !== clipId));
    if (activeClipId === clipId) setActiveClipId(null);
  };

  const handleDeleteClipsBulk = async (clipIds: string[] | null) => {
    if (!selectedId) return;
    await api.deleteClipsBulk(selectedId, clipIds);
    if (!clipIds || clipIds.length === 0) {
      setClips([]);
      setSelectedClipIds([]);
      setActiveClipId(null);
    } else {
      const removed = new Set(clipIds);
      setClips((prev) => prev.filter((c) => !removed.has(c.id)));
      setSelectedClipIds([]);
      setActiveClipId((prev) => (prev && !removed.has(prev) ? prev : null));
    }
  };

  const handleClearJobs = async (jobType?: string | null) => {
    const res = await api.clearJobs(jobType);
    setJobs(dedupeJobs(res.jobs));
  };

  const handleNewSession = () => {
    setSelectedId(null);
    setTranscript(null);
    setClips([]);
    setActiveClipId(null);
    setSelectedClipIds([]);
    setCenterTab("source");
    setCurrentTime(0);
    setSeekRequest(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleApplyLayoutBulk = async (scope: "all" | "selected") => {
    if (!selectedId || !activeClip) return;
    const targetIds = scope === "selected" ? selectedClipIds : null;
    await api.applyLayoutBulk(selectedId, {
      clip_ids: targetIds,
      layout_config: activeClip.layout_config,
    });
    setClips((prev) =>
      prev.map((c) =>
        scope === "all" || selectedClipIds.includes(c.id)
          ? { ...c, layout_config: activeClip.layout_config }
          : c
      )
    );
  };

  const handleApplyCaptionsToAll = async () => {
    if (!selectedId || !activeClip) return;
    await api.applyLayoutBulk(selectedId, {
      clip_ids: null,
      caption_config: activeClip.caption_config,
    });
    setClips((prev) =>
      prev.map((c) => ({ ...c, caption_config: activeClip.caption_config }))
    );
  };

  const handleEnqueueRender = async (clipIds?: string[] | null) => {
    if (!selectedId) return;
    const { jobs: newJobs } = await api.enqueueRender(selectedId, clipIds);
    setJobs((prev) => upsertJobs(prev, newJobs, { fromHttpSeed: true }));
    const list = await api.listClips(selectedId);
    setClips(list);
  };

  const handleCancelJob = async (jobId: string) => {
    await api.cancelJob(jobId);
  };

  const handleSeek = (timeSec: number) => {
    setSeekRequest((prev) => ({ time: timeSec, seq: (prev?.seq ?? 0) + 1 }));
  };

  const selectedProject = projects.find((p) => p.id === selectedId) ?? null;
  const activeClip = clips.find((c) => c.id === activeClipId) ?? null;

  const isRunningJob = (jobType: string) =>
    jobs.some(
      (j) =>
        j.project_id === selectedId &&
        j.type === jobType &&
        (j.status === "queued" || j.status === "running")
    );

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      <SystemBar
        probe={probe}
        probing={probing}
        onRefreshProbe={() => void refreshProbe()}
        onOpenSettings={() => setSettingsOpen(true)}
        onNewSession={handleNewSession}
      />

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        <aside className="lg:col-span-3 space-y-4">
          <IngestPanel
            onCreate={handleCreateProject}
            onUploadFile={handleUploadProjectFile}
          />

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <FolderKanban className="h-3.5 w-3.5" />
              Projects ({projects.length})
            </div>
            {projects.length === 0 ? (
              <p className="text-xs text-zinc-500">No projects yet.</p>
            ) : (
              <ul className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {projects.map((p) => {
                  const active = p.id === selectedId;
                  return (
                    <li
                      key={p.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                        active
                          ? "border-amber-500/70 bg-amber-500/10 text-zinc-100"
                          : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700"
                      }`}
                      onClick={() => setSelectedId(p.id)}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{p.title}</div>
                        <div className="text-[11px] text-zinc-500">
                          {p.source_type} • {p.status}
                        </div>
                      </div>
                      <button
                        type="button"
                        title="Delete project"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteProject(p.id);
                        }}
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Activity className="h-3.5 w-3.5" />
                Recent Jobs {jobs.length > 0 ? `(${jobs.length})` : ""}
              </div>
              {jobs.some((j) => j.status !== "queued" && j.status !== "running") && (
                <button
                  type="button"
                  onClick={() => void handleClearJobs(null)}
                  title="Clear finished recent jobs"
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              )}
            </div>
            {jobs.length === 0 ? (
              <p className="text-xs text-zinc-500">No jobs recorded yet.</p>
            ) : (
              <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {[...jobs]
                  .sort((a, b) => {
                    const rank = (s: string) => (s === "running" ? 0 : s === "queued" ? 1 : 2);
                    const rd = rank(a.status) - rank(b.status);
                    if (rd !== 0) return rd;
                    return b.updated_at.localeCompare(a.updated_at);
                  })
                  .map((j) => {
                    const isActiveRender =
                      j.type === "render" && (j.status === "queued" || j.status === "running");
                    const isDoneRender =
                      j.type === "render" && j.status === "done" && Boolean(j.clip_id);
                    return (
                      <li
                        key={j.id}
                        className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 text-[11px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 font-medium">
                          <span className="uppercase text-zinc-300">{j.type}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={
                                j.status === "error"
                                  ? "text-red-400"
                                  : j.status === "done"
                                    ? "text-emerald-400"
                                    : j.status === "cancelled"
                                      ? "text-zinc-500"
                                      : "text-amber-300"
                              }
                            >
                              {j.status} ({Math.round(j.progress * 100)}%)
                            </span>
                            {isActiveRender && (
                              <button
                                type="button"
                                title="Cancel render"
                                onClick={() => void handleCancelJob(j.id)}
                                className="text-zinc-400 hover:text-red-400"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isDoneRender && j.clip_id && (
                              <a
                                href={api.renderFileUrl(j.clip_id)}
                                download
                                title="Download rendered MP4"
                                className="text-emerald-400 hover:text-emerald-300"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full transition-all ${
                              j.status === "error"
                                ? "bg-red-500"
                                : j.status === "done"
                                  ? "bg-emerald-500"
                                  : j.status === "cancelled"
                                    ? "bg-zinc-600"
                                    : "bg-amber-500"
                            }`}
                            style={{ width: `${Math.round(j.progress * 100)}%` }}
                          />
                        </div>
                        {(j.error || j.message) && (
                          <p className={j.error ? "text-red-400 break-all" : "text-zinc-400"}>
                            {j.error ?? j.message}
                          </p>
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}
          </section>
        </aside>

        <section className="lg:col-span-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-zinc-800 pb-2">
            <button
              type="button"
              onClick={() => setCenterTab("source")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                centerTab === "source"
                  ? "bg-amber-500 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 border border-zinc-800 hover:bg-zinc-800"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Source &amp; Transcript
            </button>
            <button
              type="button"
              disabled={!selectedProject || !activeClip}
              onClick={() => setCenterTab("studio")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40 ${
                centerTab === "studio"
                  ? "bg-amber-500 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 border border-zinc-800 hover:bg-zinc-800"
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              Pre-Render Studio (9:16)
            </button>
          </div>

          {centerTab === "studio" && selectedProject && activeClip ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              <div className="xl:col-span-5">
                <StudioPlayer
                  project={selectedProject}
                  clip={activeClip}
                  layoutConfig={activeClip.layout_config}
                  captionConfig={activeClip.caption_config}
                  defaultWatermark={settings.default_watermark}
                  transcript={transcript}
                  currentTime={currentTime}
                  seekRequest={seekRequest}
                  onTimeUpdate={setCurrentTime}
                  onVideoElement={setStudioVideoEl}
                />
              </div>
              <div className="xl:col-span-7 space-y-4">
                <DualCropEditor
                  videoElement={studioVideoEl}
                  layoutConfig={activeClip.layout_config}
                  clipStartSec={activeClip.start_sec}
                  currentTime={currentTime}
                  srcWidth={selectedProject.width}
                  srcHeight={selectedProject.height}
                  selectedClipCount={selectedClipIds.length}
                  totalClipCount={clips.length}
                  presets={layoutPresets}
                  onChange={(nextLayout) =>
                    queueDebouncedClipPatch(activeClip.id, { layout_config: nextLayout })
                  }
                  onApplyToClips={handleApplyLayoutBulk}
                  onDetectFacecam={async () => {
                    const res = await api.detectFacecam(selectedProject.id, currentTime);
                    return {
                      top_crop: res.top_crop,
                      detector: res.detector,
                      detections_found: res.detections_found,
                    };
                  }}
                  onAnalyzeSpeaker={async (switchMode) => {
                    const res = await api.analyzeClipSpeaker(activeClip.id, switchMode);
                    setClips((prev) =>
                      prev.map((c) => (c.id === activeClip.id ? res.clip : c))
                    );
                    return {
                      keyframes: res.keyframes,
                      speaker_switches: res.speaker_switches,
                      detector: res.detector,
                    };
                  }}
                  onSavePreset={async (name) => {
                    const created = await api.createLayoutPreset(name, activeClip.layout_config);
                    setLayoutPresets((prev) => [created, ...prev]);
                  }}
                  onDeletePreset={async (id) => {
                    await api.deleteLayoutPreset(id);
                    setLayoutPresets((prev) => prev.filter((p) => p.id !== id));
                  }}
                />
                <CaptionStylePanel
                  captionConfig={activeClip.caption_config}
                  totalClipCount={clips.length}
                  presets={captionPresets}
                  onChange={(nextCap) =>
                    queueDebouncedClipPatch(activeClip.id, { caption_config: nextCap })
                  }
                  onApplyToAll={handleApplyCaptionsToAll}
                  onSavePreset={async (name) => {
                    const created = await api.createCaptionPreset(
                      name,
                      activeClip.caption_config
                    );
                    setCaptionPresets((prev) => [created, ...prev]);
                  }}
                  onDeletePreset={async (id) => {
                    await api.deleteCaptionPreset(id);
                    setCaptionPresets((prev) => prev.filter((p) => p.id !== id));
                  }}
                />
                <WatermarkPanel
                  watermark={
                    activeClip.layout_config.watermark ??
                    settings.default_watermark ?? {
                      enabled: false,
                      kind: "text",
                      text: "@KlipAdja",
                      image_path: "",
                      position: "top_right",
                      opacity: 0.75,
                      scale_pct: 18,
                      margin_px: 36,
                    }
                  }
                  totalClipCount={clips.length}
                  onChange={(nextWm) =>
                    queueDebouncedClipPatch(activeClip.id, {
                      layout_config: { ...activeClip.layout_config, watermark: nextWm },
                    })
                  }
                  onApplyToAll={async () => {
                    if (!selectedId) return;
                    const wmToApply =
                      activeClip.layout_config.watermark ?? settings.default_watermark;
                    const updatedClips = await Promise.all(
                      clips.map((c) =>
                        api.updateClip(c.id, {
                          layout_config: { ...c.layout_config, watermark: wmToApply },
                        })
                      )
                    );
                    setClips(updatedClips);
                  }}
                  onSaveAsGlobalDefault={async (wm) => {
                    const saved = await api.saveSettings({
                      ...settings,
                      default_watermark: wm,
                    });
                    setSettings(saved);
                  }}
                  onImageUploaded={(nextWm) => {
                    setSettings((prev) => ({ ...prev, default_watermark: nextWm }));
                    queueDebouncedClipPatch(activeClip.id, {
                      layout_config: { ...activeClip.layout_config, watermark: nextWm },
                    });
                  }}
                />
              </div>
            </div>
          ) : (
            <>
              <MediaPlayer
                project={selectedProject}
                activeClip={activeClip}
                currentTime={currentTime}
                seekRequest={seekRequest}
                onTimeUpdate={setCurrentTime}
              />
              <TranscriptEditor
                projectReady={selectedProject?.status === "ready"}
                transcript={transcript}
                currentTime={currentTime}
                models={probe?.whisper_models ?? []}
                defaultModel={settings.whisper_model}
                transcribing={isRunningJob("transcribe")}
                onStartTranscribe={handleStartTranscribe}
                onSaveTranscript={handleSaveTranscript}
                onSeek={handleSeek}
                onCreateClipFromRange={(s, e, t) => handleCreateManualClip(s, e, t)}
              />
            </>
          )}
        </section>

        <section className="lg:col-span-3 space-y-4">
          <RenderQueuePanel
            projectId={selectedId}
            activeClipId={activeClipId}
            selectedClipIds={selectedClipIds}
            totalCount={clips.length}
            nvencAvailable={Boolean(probe?.gpu.nvenc_available)}
            activeRenderCount={
              jobs.filter(
                (j) => j.type === "render" && (j.status === "queued" || j.status === "running")
              ).length
            }
            onEnqueue={(ids) => handleEnqueueRender(ids)}
          />
          <ClipList
            projectId={selectedId}
            hasTranscript={Boolean(transcript)}
            currentTime={currentTime}
            clips={clips}
            activeClipId={activeClipId}
            selectedClipIds={selectedClipIds}
            discovering={isRunningJob("highlights")}
            defaultProvider={settings.llm_provider}
            onSelectClip={(c) => {
              setActiveClipId(c.id);
              setCenterTab("studio");
              handleSeek(c.start_sec);
            }}
            onToggleClipSelection={(clipId) =>
              setSelectedClipIds((prev) =>
                prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
              )
            }
            onSelectAllClips={() => setSelectedClipIds(clips.map((c) => c.id))}
            onClearClipSelection={() => setSelectedClipIds([])}
            onFindHighlights={handleFindHighlights}
            onCreateManualClip={(s, e) => handleCreateManualClip(s, e)}
            onUpdateClip={handleUpdateClip}
            onDeleteClip={handleDeleteClip}
            onDeleteClipsBulk={handleDeleteClipsBulk}
            onRenderClip={(clipId) => handleEnqueueRender([clipId])}
          />
        </section>
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        probe={probe}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
}

export default App;
