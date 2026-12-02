import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, FolderKanban, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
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
  ToolsUpdateCheckResponse,
  Transcript,
} from "./types/api";
import { TitleBar } from "./components/TitleBar";
import { StatusBar } from "./components/StatusBar";
import { SettingsModal } from "./components/SettingsModal";
import { IngestPanel } from "./components/IngestPanel";
import { ProjectList } from "./components/ProjectList";
import { JobsDrawer } from "./components/JobsDrawer";
import { MediaPlayer } from "./components/MediaPlayer";
import { TranscriptEditor } from "./components/TranscriptEditor";
import { ClipList } from "./components/ClipList";
import { StudioPlayer } from "./components/StudioPlayer";
import { StudioInspector } from "./components/StudioInspector";
import { RenderQueuePanel } from "./components/RenderQueuePanel";
import { Expander } from "./components/ui";

export function App() {
  const [probe, setProbe] = useState<SystemProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [toolUpdates, setToolUpdates] = useState<ToolsUpdateCheckResponse | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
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
  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [jobsDrawerOpen, setJobsDrawerOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    const saved = localStorage.getItem("klipadja-theme");
    return saved === "light" ? "light" : "dark";
  });
  const patchTimerRef = useRef<number | undefined>(undefined);
  const selectedIdRef = useRef<string | null>(selectedId);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem("klipadja-theme", theme);
  }, [theme]);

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

  const checkToolUpdates = useCallback(async () => {
    setCheckingUpdates(true);
    try {
      const res = await api.checkToolUpdates();
      setToolUpdates(res);
    } catch {
      // ignore transient or offline error
    } finally {
      setCheckingUpdates(false);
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
    } catch {
      // handled in UI state
    }
  }, []);

  useEffect(() => {
    void refreshProbe();
    void refreshAll();
    void checkToolUpdates();
  }, [refreshProbe, refreshAll, checkToolUpdates]);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "1") {
        e.preventDefault();
        setCenterTab("source");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "2" && selectedProject && activeClip) {
        e.preventDefault();
        setCenterTab("studio");
        return;
      }
      if (e.key === "Escape") {
        if (settingsOpen) setSettingsOpen(false);
        else if (jobsDrawerOpen) setJobsDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedProject, activeClip, settingsOpen, jobsDrawerOpen]);

  const isRunningJob = (jobType: string) =>
    jobs.some(
      (j) =>
        j.project_id === selectedId &&
        j.type === jobType &&
        (j.status === "queued" || j.status === "running")
    );

  const activeRenderCount = jobs.filter(
    (j) => j.type === "render" && (j.status === "queued" || j.status === "running")
  ).length;

  const missingToolsSummary: string[] = [];
  if (probe) {
    if (!probe.ffmpeg.available) missingToolsSummary.push("ffmpeg");
    if (!probe.ffprobe.available) missingToolsSummary.push("ffprobe");
    if (!probe.yt_dlp.available) missingToolsSummary.push("yt-dlp");
    if (!probe.whisper_cli.available) missingToolsSummary.push("whisper-cli");
    if (probe.whisper_models.length === 0) missingToolsSummary.push("Model Whisper");
  }

  const updateToolsList =
    toolUpdates?.tools.filter((t) => toolUpdates.updates_available.includes(t.id)) ?? [];

  const renderQueueNode = (
    <RenderQueuePanel
      projectId={selectedId}
      activeClipId={activeClipId}
      selectedClipIds={selectedClipIds}
      totalCount={clips.length}
      nvencAvailable={Boolean(probe?.gpu.nvenc_available)}
      activeRenderCount={activeRenderCount}
      onEnqueue={(ids) => handleEnqueueRender(ids)}
    />
  );

  const clipListNode = (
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
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--mica-bg)] text-[var(--text-primary)]">
      <TitleBar
        probe={probe}
        probing={probing}
        activeProject={selectedProject}
        hasActiveClip={Boolean(activeClip)}
        centerTab={centerTab}
        onChangeTab={setCenterTab}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        onRefreshProbe={() => void refreshProbe()}
        onOpenSettings={() => setSettingsOpen(true)}
        onNewSession={handleNewSession}
      />

      {!bannerDismissed && probe && missingToolsSummary.length > 0 ? (
        <div
          style={{
            backgroundColor: "var(--status-warning-bg)",
            borderColor: "var(--status-warning-border)",
          }}
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 text-xs"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle
              style={{ color: "var(--status-warning)" }}
              className="h-3.5 w-3.5 shrink-0"
            />
            <span className="truncate text-[var(--text-primary)]">
              <strong>Setup Tools Belum Lengkap:</strong>{" "}
              <span className="text-[var(--text-secondary)]">
                {missingToolsSummary.join(", ")} belum tersedia. Download langsung lewat Settings
                atau letakkan di{" "}
                <code className="text-[var(--text-primary)]">{probe.bin_dir}</code>.
              </span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              style={{
                backgroundColor: "var(--accent-primary)",
                color: "var(--accent-text)",
              }}
              className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-semibold hover:opacity-90"
            >
              <Download className="h-3 w-3" />
              Setup &amp; Download Tools
            </button>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Tutup banner setup"
              className="rounded-[4px] p-1 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : !bannerDismissed && updateToolsList.length > 0 ? (
        <div
          style={{
            backgroundColor: "var(--status-info-bg)",
            borderColor: "var(--status-info-border)",
          }}
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 text-xs"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Download
              style={{ color: "var(--status-info)" }}
              className="h-3.5 w-3.5 shrink-0"
            />
            <span className="truncate text-[var(--text-primary)]">
              <strong>Update Tools Tersedia:</strong>{" "}
              <span className="text-[var(--text-secondary)]">
                {updateToolsList
                  .map((t) => `${t.name}${t.latest_version ? ` (${t.latest_version})` : ""}`)
                  .join(", ")}
              </span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              style={{
                borderColor: "var(--status-info-border)",
                color: "var(--status-info)",
              }}
              className="inline-flex items-center gap-1 rounded-[4px] border bg-[var(--control-bg)] px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--control-hover)]"
            >
              <Download className="h-3 w-3" />
              Update di Settings
            </button>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Tutup banner update"
              className="rounded-[4px] p-1 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Collapsible Navigation Rail (Always Projects & Ingest) */}
        {leftRailOpen ? (
          <aside className="flex min-h-0 w-[260px] shrink-0 flex-col gap-3 border-r border-[var(--stroke-divider)] bg-[var(--layer-default)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Projects &amp; Ingest
              </span>

              <button
                type="button"
                onClick={() => setLeftRailOpen(false)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="rounded-[4px] p-1 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <Expander
                title="New Project Ingest"
                defaultOpen={true}
              >
                <IngestPanel
                  onCreate={handleCreateProject}
                  onUploadFile={handleUploadProjectFile}
                />
              </Expander>

              <ProjectList
                projects={projects}
                selectedId={selectedId}
                onSelect={(id) => setSelectedId(id)}
                onDelete={handleDeleteProject}
              />
            </div>
          </aside>
        ) : (
          <aside className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-[var(--stroke-divider)] bg-[var(--layer-default)] py-2.5">
            <button
              type="button"
              onClick={() => setLeftRailOpen(true)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="rounded-[4px] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setLeftRailOpen(true)}
              title={`Projects (${projects.length})`}
              aria-label="Open Projects rail"
              className="relative rounded-[4px] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--control-hover)] hover:text-[var(--text-primary)]"
            >
              <FolderKanban className="h-4 w-4" />
            </button>
          </aside>
        )}

        {/* Center Stage */}
        <main
          className={
            centerTab === "studio" && selectedProject && activeClip
              ? "min-h-0 min-w-0 flex-1 overflow-hidden p-3"
              : "min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-4"
          }
        >
          {centerTab === "studio" && selectedProject && activeClip ? (
            <div className="flex h-full min-h-0 items-stretch gap-3 overflow-x-auto">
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
              <StudioInspector
                clip={activeClip}
                videoElement={studioVideoEl}
                currentTime={currentTime}
                srcWidth={selectedProject.width}
                srcHeight={selectedProject.height}
                selectedClipCount={selectedClipIds.length}
                totalClipCount={clips.length}
                layoutPresets={layoutPresets}
                captionPresets={captionPresets}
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
                onChangeLayout={(nextLayout) =>
                  queueDebouncedClipPatch(activeClip.id, { layout_config: nextLayout })
                }
                onApplyLayoutToClips={handleApplyLayoutBulk}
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
                onSaveLayoutPreset={async (name) => {
                  const created = await api.createLayoutPreset(name, activeClip.layout_config);
                  setLayoutPresets((prev) => [created, ...prev]);
                }}
                onDeleteLayoutPreset={async (id) => {
                  await api.deleteLayoutPreset(id);
                  setLayoutPresets((prev) => prev.filter((p) => p.id !== id));
                }}
                onChangeCaption={(nextCap) =>
                  queueDebouncedClipPatch(activeClip.id, { caption_config: nextCap })
                }
                onApplyCaptionsToAll={handleApplyCaptionsToAll}
                onSaveCaptionPreset={async (name) => {
                  const created = await api.createCaptionPreset(
                    name,
                    activeClip.caption_config
                  );
                  setCaptionPresets((prev) => [created, ...prev]);
                }}
                onDeleteCaptionPreset={async (id) => {
                  await api.deleteCaptionPreset(id);
                  setCaptionPresets((prev) => prev.filter((p) => p.id !== id));
                }}
                onChangeWatermark={(nextWm) =>
                  queueDebouncedClipPatch(activeClip.id, {
                    layout_config: { ...activeClip.layout_config, watermark: nextWm },
                  })
                }
                onApplyWatermarkToAll={async () => {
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
                onSaveWatermarkDefault={async (wm) => {
                  const saved = await api.saveSettings({
                    ...settings,
                    default_watermark: wm,
                  });
                  setSettings(saved);
                }}
                onWatermarkImageUploaded={(nextWm) => {
                  setSettings((prev) => ({ ...prev, default_watermark: nextWm }));
                  queueDebouncedClipPatch(activeClip.id, {
                    layout_config: { ...activeClip.layout_config, watermark: nextWm },
                  });
                }}
                onRenderClip={(clipId) => handleEnqueueRender([clipId])}
              />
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
        </main>

        {/* Right Clips & Export Panel (Always pinned on the right across all modes) */}
        <aside className="flex min-h-0 w-[330px] xl:w-[360px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-[var(--stroke-divider)] bg-[var(--layer-default)] p-3">
          {renderQueueNode}
          {clipListNode}
        </aside>
      </div>

      <StatusBar
        probe={probe}
        jobs={jobs}
        projectCount={projects.length}
        clipCount={clips.length}
        onClickJobs={() => setJobsDrawerOpen((v) => !v)}
      />

      <JobsDrawer
        open={jobsDrawerOpen}
        jobs={jobs}
        onClose={() => setJobsDrawerOpen(false)}
        onClearJobs={handleClearJobs}
        onCancelJob={handleCancelJob}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        probe={probe}
        toolUpdates={toolUpdates}
        checkingUpdates={checkingUpdates}
        onCheckToolUpdates={checkToolUpdates}
        onRefreshProbe={refreshProbe}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
}

export default App;
