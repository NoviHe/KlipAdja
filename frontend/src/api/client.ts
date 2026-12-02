import type {
  AppSettings,
  ApplyLayoutRequest,
  CaptionConfig,
  CaptionPreset,
  Clip,
  CreateClipRequest,
  CreateProjectRequest,
  CreateProjectResponse,
  HighlightOptions,
  Job,
  JobEvent,
  LayoutConfig,
  LayoutPreset,
  Project,
  ProjectDetailResponse,
  SystemProbe,
  ToolDownloadProgress,
  ToolsUpdateCheckResponse,
  TranscribeRequest,
  Transcript,
  UpdateClipRequest,
} from "../types/api";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) msg = body.error;
    } catch {
      // ignore non-json body
    }
    throw new Error(msg);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  getProbe: () => request<SystemProbe>("/api/system/probe"),
  pickLocalVideo: () =>
    request<{ path: string | null }>("/api/system/pick-video", {
      method: "POST",
    }),
  pickFile: (opts?: { title?: string; filter?: string }) =>
    request<{ path: string | null }>("/api/system/pick-file", {
      method: "POST",
      body: JSON.stringify(opts ?? {}),
    }),
  openFolder: (
    target: "bin" | "models" | "data" | "projects" | "renders",
    projectId?: string | null
  ) =>
    request<{ opened: string }>("/api/system/open-folder", {
      method: "POST",
      body: JSON.stringify(
        projectId ? { target, project_id: projectId } : { target }
      ),
    }),
  checkToolUpdates: () =>
    request<ToolsUpdateCheckResponse>("/api/system/tools/check-updates"),
  installTool: (id: string) =>
    request<ToolDownloadProgress>("/api/system/tools/install", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  getToolDownloads: () =>
    request<Record<string, ToolDownloadProgress>>("/api/system/tools/downloads"),
  getSettings: () => request<AppSettings>("/api/settings"),
  saveSettings: (settings: AppSettings) =>
    request<AppSettings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  testLlmConnection: (payload: {
    llm_provider: string;
    llm_base_url: string;
    llm_model: string;
    llm_api_key: string;
  }) =>
    request<{
      ok: boolean;
      status_code: number | null;
      latency_ms: number;
      reply_preview: string | null;
      error: string | null;
    }>("/api/settings/test-llm", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadWatermarkImage: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/settings/watermark-upload", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      throw new Error(`Watermark upload failed (HTTP ${res.status})`);
    }
    return (await res.json()) as { image_path: string; settings: AppSettings };
  },
  watermarkImageUrl: () => "/api/settings/watermark-image",
  listProjects: () => request<Project[]>("/api/projects"),
  getProject: (id: string) => request<ProjectDetailResponse>(`/api/projects/${id}`),
  createProject: (payload: CreateProjectRequest) =>
    request<CreateProjectResponse>("/api/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  uploadProjectFile: (
    file: File,
    title?: string,
    onProgress?: (pct: number) => void
  ): Promise<CreateProjectResponse> =>
    new Promise((resolve, reject) => {
      const form = new FormData();
      if (title && title.trim()) {
        form.append("title", title.trim());
      }
      form.append("file", file);

      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/projects/upload");
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as CreateProjectResponse);
          } catch {
            reject(new Error("Invalid JSON response from upload"));
          }
        } else {
          try {
            const parsed = JSON.parse(xhr.responseText) as { error?: string };
            reject(new Error(parsed.error || `Upload failed (HTTP ${xhr.status})`));
          } catch {
            reject(new Error(`Upload failed (HTTP ${xhr.status})`));
          }
        }
      };
      xhr.onerror = () => reject(new Error("Network error during file upload"));
      xhr.send(form);
    }),
  deleteProject: (id: string) =>
    request<void>(`/api/projects/${id}`, { method: "DELETE" }),
  startTranscribe: (projectId: string, payload: TranscribeRequest) =>
    request<{ job: Job }>(`/api/projects/${projectId}/transcribe`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getTranscript: (projectId: string) =>
    request<Transcript>(`/api/projects/${projectId}/transcript`),
  saveTranscript: (projectId: string, transcript: Transcript) =>
    request<Transcript>(`/api/projects/${projectId}/transcript`, {
      method: "PUT",
      body: JSON.stringify(transcript),
    }),
  startHighlights: (projectId: string, opts: HighlightOptions) =>
    request<{ job: Job }>(`/api/projects/${projectId}/highlights`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),
  detectFacecam: (projectId: string, atSec?: number) =>
    request<{
      top_crop: { x: number; y: number; w: number; h: number };
      frames_analyzed: number;
      detections_found: number;
      detector: string;
    }>(`/api/projects/${projectId}/detect-facecam`, {
      method: "POST",
      body: JSON.stringify({ at_sec: atSec ?? null }),
    }),
  analyzeClipSpeaker: (clipId: string, switchMode?: "smooth" | "cut") =>
    request<{
      clip: Clip;
      keyframes: number;
      speaker_switches: number;
      frames_analyzed: number;
      detector: string;
    }>(`/api/clips/${clipId}/analyze-speaker`, {
      method: "POST",
      body: JSON.stringify({ switch_mode: switchMode ?? null }),
    }),
  listClips: (projectId: string) =>
    request<Clip[]>(`/api/projects/${projectId}/clips`),
  createClip: (projectId: string, payload: CreateClipRequest) =>
    request<Clip>(`/api/projects/${projectId}/clips`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateClip: (clipId: string, payload: UpdateClipRequest) =>
    request<Clip>(`/api/clips/${clipId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteClip: (clipId: string) =>
    request<void>(`/api/clips/${clipId}`, { method: "DELETE" }),
  deleteClipsBulk: (projectId: string, clipIds?: string[] | null) =>
    request<{ deleted: number }>(`/api/projects/${projectId}/clips/delete-bulk`, {
      method: "POST",
      body: JSON.stringify({ clip_ids: clipIds && clipIds.length > 0 ? clipIds : null }),
    }),
  applyLayoutBulk: (projectId: string, payload: ApplyLayoutRequest) =>
    request<{ updated: number }>(`/api/projects/${projectId}/clips/apply-layout`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listLayoutPresets: () => request<LayoutPreset[]>("/api/presets/layouts"),
  createLayoutPreset: (name: string, layout_config: LayoutConfig) =>
    request<LayoutPreset>("/api/presets/layouts", {
      method: "POST",
      body: JSON.stringify({ name, layout_config }),
    }),
  deleteLayoutPreset: (id: string) =>
    request<void>(`/api/presets/layouts/${id}`, { method: "DELETE" }),
  listCaptionPresets: () => request<CaptionPreset[]>("/api/presets/captions"),
  createCaptionPreset: (name: string, caption_config: CaptionConfig) =>
    request<CaptionPreset>("/api/presets/captions", {
      method: "POST",
      body: JSON.stringify({ name, caption_config }),
    }),
  deleteCaptionPreset: (id: string) =>
    request<void>(`/api/presets/captions/${id}`, { method: "DELETE" }),
  enqueueRender: (projectId: string, clipIds?: string[] | null) =>
    request<{ jobs: Job[] }>("/api/render/enqueue", {
      method: "POST",
      body: JSON.stringify({
        project_id: projectId,
        clip_ids: clipIds && clipIds.length > 0 ? clipIds : null,
      }),
    }),
  cancelJob: (jobId: string) =>
    request<{ cancelled: boolean }>(`/api/jobs/${jobId}/cancel`, {
      method: "POST",
    }),
  renderFileUrl: (clipId: string) => `/api/clips/${clipId}/render-file`,
  listJobs: () => request<Job[]>("/api/jobs"),
  clearJobs: (jobType?: string | null) =>
    request<{ deleted: number; jobs: Job[] }>("/api/jobs/clear", {
      method: "POST",
      body: JSON.stringify({ job_type: jobType ?? null }),
    }),
};

export function connectJobsWebSocket(onEvent: (ev: JobEvent) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: number | undefined;

  const connect = () => {
    if (closed) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${window.location.host}/ws/jobs`);
    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as JobEvent;
        onEvent(parsed);
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = () => {
      if (!closed) {
        timer = window.setTimeout(connect, 2000);
      }
    };
  };

  connect();
  return () => {
    closed = true;
    if (timer !== undefined) window.clearTimeout(timer);
    ws?.close();
  };
}
