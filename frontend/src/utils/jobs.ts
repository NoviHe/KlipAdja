import type { Job, JobEvent } from "../types/api";

export const MAX_RECENT_JOBS = 200;

export function jobStatusRank(status: string): number {
  if (status === "queued") return 0;
  if (status === "running") return 1;
  if (status === "done" || status === "error" || status === "cancelled") return 2;
  return 1;
}

export function mergeJob(existing: Job, incoming: Job, fromHttpSeed = false): Job {
  const existingRank = jobStatusRank(existing.status);
  const incomingRank = jobStatusRank(incoming.status);

  if (incomingRank < existingRank) {
    return fromHttpSeed ? { ...existing, created_at: incoming.created_at } : existing;
  }

  if (
    existingRank === 1 &&
    incomingRank === 1 &&
    existing.status === "running" &&
    incoming.status === "running" &&
    incoming.progress < existing.progress
  ) {
    return fromHttpSeed ? { ...existing, created_at: incoming.created_at } : existing;
  }

  return {
    ...incoming,
    created_at: fromHttpSeed ? incoming.created_at : existing.created_at,
  };
}

export function upsertJobs(
  prev: Job[],
  incoming: Job[],
  opts?: { fromHttpSeed?: boolean }
): Job[] {
  const fromHttpSeed = opts?.fromHttpSeed ?? false;
  const existingMap = new Map<string, Job>();
  const existingOrder: string[] = [];

  for (const job of prev) {
    const cur = existingMap.get(job.id);
    if (cur) {
      existingMap.set(job.id, mergeJob(cur, job, false));
    } else {
      existingMap.set(job.id, job);
      existingOrder.push(job.id);
    }
  }

  const newMap = new Map<string, Job>();
  const newOrder: string[] = [];

  for (const inc of incoming) {
    const existing = existingMap.get(inc.id);
    if (existing) {
      existingMap.set(inc.id, mergeJob(existing, inc, fromHttpSeed));
      continue;
    }
    const pendingNew = newMap.get(inc.id);
    if (pendingNew) {
      newMap.set(inc.id, mergeJob(pendingNew, inc, fromHttpSeed));
    } else {
      newMap.set(inc.id, inc);
      newOrder.push(inc.id);
    }
  }

  const newlyAdded = newOrder.map((id) => newMap.get(id)!);
  const existingUniqueUpdated = existingOrder.map((id) => existingMap.get(id)!);
  return [...newlyAdded, ...existingUniqueUpdated].slice(0, MAX_RECENT_JOBS);
}

export function applyJobEvent(
  prev: Job[],
  ev: JobEvent,
  nowIso = new Date().toISOString()
): Job[] {
  const asJob: Job = {
    id: ev.job_id,
    project_id: ev.project_id,
    clip_id: ev.clip_id,
    type: ev.type,
    status: ev.status,
    progress: ev.progress,
    message: ev.message,
    error: ev.error,
    created_at: nowIso,
    updated_at: nowIso,
  };
  return upsertJobs(prev, [asJob], { fromHttpSeed: false });
}

export function dedupeJobs(list: Job[]): Job[] {
  const seen = new Set<string>();
  const out: Job[] = [];
  for (const job of list) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    out.push(job);
    if (out.length >= MAX_RECENT_JOBS) break;
  }
  return out;
}
