use klipadja_core::models::{
    CaptionConfig, CaptionPreset, Clip, Job, LayoutConfig, LayoutPreset, Project,
};
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::sync::{Arc, Mutex};

#[derive(Debug, Default)]
pub struct ClipPatch {
    pub title: Option<String>,
    pub description: Option<String>,
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
    pub layout_config: Option<LayoutConfig>,
    pub caption_config: Option<CaptionConfig>,
    pub words_override_json: Option<Option<String>>,
}

#[derive(Clone)]
pub struct Db {
    conn: Arc<Mutex<Connection>>,
}

impl Db {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.init_schema()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> anyhow::Result<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                source_type TEXT NOT NULL,
                source_url TEXT,
                media_path TEXT NOT NULL,
                width INTEGER NOT NULL DEFAULT 0,
                height INTEGER NOT NULL DEFAULT 0,
                fps REAL NOT NULL DEFAULT 0.0,
                duration_sec REAL NOT NULL DEFAULT 0.0,
                heatmap_json TEXT,
                transcript_path TEXT,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS clips (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                order_index INTEGER NOT NULL,
                title TEXT NOT NULL,
                description TEXT,
                start_sec REAL NOT NULL,
                end_sec REAL NOT NULL,
                hook_score REAL,
                reason TEXT,
                source TEXT NOT NULL,
                layout_config_json TEXT NOT NULL,
                caption_config_json TEXT NOT NULL,
                words_override_json TEXT,
                render_status TEXT NOT NULL DEFAULT 'idle',
                render_path TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS layout_presets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                layout_config_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS caption_presets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                caption_config_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                clip_id TEXT,
                type TEXT NOT NULL,
                status TEXT NOT NULL,
                progress REAL NOT NULL DEFAULT 0.0,
                message TEXT,
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            ",
        )?;

        let mut stmt = conn.prepare("PRAGMA table_info(clips)")?;
        let has_description = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(Result::ok)
            .any(|col| col == "description");
        drop(stmt);
        if !has_description {
            conn.execute("ALTER TABLE clips ADD COLUMN description TEXT", [])?;
        }

        Ok(())
    }

    pub fn insert_project(&self, p: &Project) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "INSERT INTO projects (
                id, title, source_type, source_url, media_path,
                width, height, fps, duration_sec, heatmap_json,
                transcript_path, status, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                p.id,
                p.title,
                p.source_type,
                p.source_url,
                p.media_path,
                p.width,
                p.height,
                p.fps,
                p.duration_sec,
                p.heatmap_json,
                p.transcript_path,
                p.status,
                p.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_projects(&self) -> anyhow::Result<Vec<Project>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, title, source_type, source_url, media_path,
                    width, height, fps, duration_sec, heatmap_json,
                    transcript_path, status, created_at
             FROM projects
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], map_project)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn get_project(&self, id: &str) -> anyhow::Result<Option<Project>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, title, source_type, source_url, media_path,
                    width, height, fps, duration_sec, heatmap_json,
                    transcript_path, status, created_at
             FROM projects
             WHERE id = ?1",
        )?;
        let project = stmt.query_row(params![id], map_project).optional()?;
        Ok(project)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_project_ingest_result(
        &self,
        id: &str,
        title: Option<&str>,
        media_path: &str,
        width: i64,
        height: i64,
        fps: f64,
        duration_sec: f64,
        heatmap_json: Option<&str>,
        status: &str,
    ) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "UPDATE projects
             SET title = COALESCE(?2, title),
                 media_path = ?3,
                 width = ?4,
                 height = ?5,
                 fps = ?6,
                 duration_sec = ?7,
                 heatmap_json = COALESCE(?8, heatmap_json),
                 status = ?9
             WHERE id = ?1",
            params![
                id,
                title,
                media_path,
                width,
                height,
                fps,
                duration_sec,
                heatmap_json,
                status,
            ],
        )?;
        Ok(())
    }

    pub fn update_project_status(&self, id: &str, status: &str) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "UPDATE projects SET status = ?2 WHERE id = ?1",
            params![id, status],
        )?;
        Ok(())
    }

    pub fn update_project_transcript_path(
        &self,
        id: &str,
        transcript_path: &str,
    ) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "UPDATE projects SET transcript_path = ?2 WHERE id = ?1",
            params![id, transcript_path],
        )?;
        Ok(())
    }

    pub fn delete_project(&self, id: &str) -> anyhow::Result<bool> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let changed = conn.execute("DELETE FROM projects WHERE id = ?1", params![id])?;
        Ok(changed > 0)
    }

    pub fn next_clip_order_index(&self, project_id: &str) -> anyhow::Result<i64> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let next: i64 = conn.query_row(
            "SELECT COALESCE(MAX(order_index) + 1, 0) FROM clips WHERE project_id = ?1",
            params![project_id],
            |row| row.get(0),
        )?;
        Ok(next)
    }

    pub fn insert_clip(&self, c: &Clip) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let layout_json = serde_json::to_string(&c.layout_config)?;
        let caption_json = serde_json::to_string(&c.caption_config)?;
        conn.execute(
            "INSERT INTO clips (
                id, project_id, order_index, title, description, start_sec, end_sec,
                hook_score, reason, source, layout_config_json, caption_config_json,
                words_override_json, render_status, render_path, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
            params![
                c.id,
                c.project_id,
                c.order_index,
                c.title,
                c.description,
                c.start_sec,
                c.end_sec,
                c.hook_score,
                c.reason,
                c.source,
                layout_json,
                caption_json,
                c.words_override_json,
                c.render_status,
                c.render_path,
                c.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_clip(&self, clip_id: &str) -> anyhow::Result<Option<Clip>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, project_id, order_index, title, start_sec, end_sec,
                    hook_score, reason, source, layout_config_json, caption_config_json,
                    words_override_json, render_status, render_path, created_at, description
             FROM clips
             WHERE id = ?1",
        )?;
        let clip = stmt.query_row(params![clip_id], map_clip).optional()?;
        Ok(clip)
    }

    pub fn update_clip(&self, clip_id: &str, patch: &ClipPatch) -> anyhow::Result<Option<Clip>> {
        let Some(mut existing) = self.get_clip(clip_id)? else {
            return Ok(None);
        };
        if let Some(ref title) = patch.title {
            existing.title = title.clone();
        }
        if let Some(ref desc) = patch.description {
            existing.description = Some(desc.trim().to_string()).filter(|s| !s.is_empty());
        }
        if let Some(s) = patch.start_sec {
            existing.start_sec = s;
        }
        if let Some(e) = patch.end_sec {
            existing.end_sec = e;
        }
        if let Some(ref lc) = patch.layout_config {
            existing.layout_config = lc.clone();
        }
        if let Some(ref cc) = patch.caption_config {
            existing.caption_config = cc.clone();
        }
        if let Some(ref wo) = patch.words_override_json {
            existing.words_override_json = wo.clone();
        }

        let layout_json = serde_json::to_string(&existing.layout_config)?;
        let caption_json = serde_json::to_string(&existing.caption_config)?;
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "UPDATE clips
             SET title = ?2,
                 description = ?3,
                 start_sec = ?4,
                 end_sec = ?5,
                 layout_config_json = ?6,
                 caption_config_json = ?7,
                 words_override_json = ?8
             WHERE id = ?1",
            params![
                clip_id,
                existing.title,
                existing.description,
                existing.start_sec,
                existing.end_sec,
                layout_json,
                caption_json,
                existing.words_override_json,
            ],
        )?;
        Ok(Some(existing))
    }

    pub fn delete_clip(&self, clip_id: &str) -> anyhow::Result<bool> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let changed = conn.execute("DELETE FROM clips WHERE id = ?1", params![clip_id])?;
        Ok(changed > 0)
    }

    pub fn delete_clips_bulk(
        &self,
        project_id: &str,
        clip_ids: Option<&[String]>,
    ) -> anyhow::Result<(usize, Vec<String>)> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut render_paths = Vec::new();
        let mut deleted = 0usize;

        match clip_ids {
            Some(ids) if !ids.is_empty() => {
                for cid in ids {
                    if let Ok(Some(rp)) = conn
                        .query_row(
                            "SELECT render_path FROM clips WHERE project_id = ?1 AND id = ?2",
                            params![project_id, cid],
                            |row| row.get::<_, Option<String>>(0),
                        )
                        .optional()
                    {
                        if let Some(p) = rp.filter(|s| !s.trim().is_empty()) {
                            render_paths.push(p);
                        }
                    }
                    deleted += conn.execute(
                        "DELETE FROM clips WHERE project_id = ?1 AND id = ?2",
                        params![project_id, cid],
                    )?;
                }
            }
            _ => {
                let mut stmt = conn.prepare(
                    "SELECT render_path FROM clips WHERE project_id = ?1 AND render_path IS NOT NULL",
                )?;
                let rows = stmt.query_map(params![project_id], |row| row.get::<_, String>(0))?;
                for row in rows {
                    let p = row?;
                    if !p.trim().is_empty() {
                        render_paths.push(p);
                    }
                }
                drop(stmt);
                deleted = conn.execute(
                    "DELETE FROM clips WHERE project_id = ?1",
                    params![project_id],
                )?;
            }
        }
        Ok((deleted, render_paths))
    }

    pub fn bulk_apply_layout(
        &self,
        project_id: &str,
        clip_ids: Option<&[String]>,
        layout: Option<&LayoutConfig>,
        caption: Option<&CaptionConfig>,
    ) -> anyhow::Result<usize> {
        let layout_json = layout.map(serde_json::to_string).transpose()?;
        let caption_json = caption.map(serde_json::to_string).transpose()?;
        if layout_json.is_none() && caption_json.is_none() {
            return Ok(0);
        }

        let conn = self.conn.lock().expect("db lock poisoned");
        let mut updated = 0usize;
        match clip_ids {
            Some(ids) if !ids.is_empty() => {
                for cid in ids {
                    updated += conn.execute(
                        "UPDATE clips
                         SET layout_config_json = COALESCE(?3, layout_config_json),
                             caption_config_json = COALESCE(?4, caption_config_json)
                         WHERE project_id = ?1 AND id = ?2",
                        params![project_id, cid, layout_json, caption_json],
                    )?;
                }
            }
            _ => {
                updated = conn.execute(
                    "UPDATE clips
                     SET layout_config_json = COALESCE(?2, layout_config_json),
                         caption_config_json = COALESCE(?3, caption_config_json)
                     WHERE project_id = ?1",
                    params![project_id, layout_json, caption_json],
                )?;
            }
        }
        Ok(updated)
    }

    pub fn list_clips(&self, project_id: &str) -> anyhow::Result<Vec<Clip>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, project_id, order_index, title, start_sec, end_sec,
                    hook_score, reason, source, layout_config_json, caption_config_json,
                    words_override_json, render_status, render_path, created_at, description
             FROM clips
             WHERE project_id = ?1
             ORDER BY order_index ASC, created_at ASC",
        )?;
        let rows = stmt.query_map(params![project_id], map_clip)?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn insert_job(&self, job: &Job) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "INSERT INTO jobs (
                id, project_id, clip_id, type, status, progress,
                message, error, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                job.id,
                job.project_id,
                job.clip_id,
                job.job_type,
                job.status,
                job.progress,
                job.message,
                job.error,
                job.created_at,
                job.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn update_job(
        &self,
        id: &str,
        status: &str,
        progress: f64,
        message: Option<&str>,
        error: Option<&str>,
        updated_at: &str,
    ) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "UPDATE jobs
             SET status = ?2,
                 progress = ?3,
                 message = ?4,
                 error = ?5,
                 updated_at = ?6
             WHERE id = ?1",
            params![id, status, progress, message, error, updated_at],
        )?;
        Ok(())
    }

    pub fn list_jobs(&self, limit: usize) -> anyhow::Result<Vec<Job>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, project_id, clip_id, type, status, progress,
                    message, error, created_at, updated_at
             FROM jobs
             ORDER BY created_at DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(Job {
                id: row.get(0)?,
                project_id: row.get(1)?,
                clip_id: row.get(2)?,
                job_type: row.get(3)?,
                status: row.get(4)?,
                progress: row.get(5)?,
                message: row.get(6)?,
                error: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn clear_finished_jobs(&self, job_type: Option<&str>) -> anyhow::Result<usize> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let deleted = match job_type.map(str::trim).filter(|s| !s.is_empty()) {
            Some(jtype) => conn.execute(
                "DELETE FROM jobs WHERE type = ?1 AND status NOT IN ('queued', 'running')",
                params![jtype],
            )?,
            None => conn.execute(
                "DELETE FROM jobs WHERE status NOT IN ('queued', 'running')",
                [],
            )?,
        };
        Ok(deleted)
    }

    pub fn recover_interrupted_jobs(&self) -> anyhow::Result<usize> {
        let now = chrono::Utc::now().to_rfc3339();
        let conn = self.conn.lock().expect("db lock poisoned");
        let jobs_fixed = conn.execute(
            "UPDATE jobs
             SET status = 'error',
                 error = COALESCE(error, 'Interrupted by app restart'),
                 updated_at = ?1
             WHERE status IN ('queued', 'running')",
            params![now],
        )?;
        let clips_fixed = conn.execute(
            "UPDATE clips
             SET render_status = 'idle'
             WHERE render_status IN ('queued', 'rendering')",
            [],
        )?;
        Ok(jobs_fixed + clips_fixed)
    }

    pub fn insert_layout_preset(&self, preset: &LayoutPreset) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let json = serde_json::to_string(&preset.layout_config)?;
        conn.execute(
            "INSERT INTO layout_presets (id, name, layout_config_json, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![preset.id, preset.name, json, preset.created_at],
        )?;
        Ok(())
    }

    pub fn list_layout_presets(&self) -> anyhow::Result<Vec<LayoutPreset>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, name, layout_config_json, created_at
             FROM layout_presets
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            let raw: String = row.get(2)?;
            let layout_config: LayoutConfig = serde_json::from_str(&raw).unwrap_or_default();
            Ok(LayoutPreset {
                id: row.get(0)?,
                name: row.get(1)?,
                layout_config,
                created_at: row.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn delete_layout_preset(&self, id: &str) -> anyhow::Result<bool> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let changed = conn.execute("DELETE FROM layout_presets WHERE id = ?1", params![id])?;
        Ok(changed > 0)
    }

    pub fn insert_caption_preset(&self, preset: &CaptionPreset) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let json = serde_json::to_string(&preset.caption_config)?;
        conn.execute(
            "INSERT INTO caption_presets (id, name, caption_config_json, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![preset.id, preset.name, json, preset.created_at],
        )?;
        Ok(())
    }

    pub fn list_caption_presets(&self) -> anyhow::Result<Vec<CaptionPreset>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, name, caption_config_json, created_at
             FROM caption_presets
             ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            let raw: String = row.get(2)?;
            let caption_config: CaptionConfig = serde_json::from_str(&raw).unwrap_or_default();
            Ok(CaptionPreset {
                id: row.get(0)?,
                name: row.get(1)?,
                caption_config,
                created_at: row.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn delete_caption_preset(&self, id: &str) -> anyhow::Result<bool> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let changed = conn.execute("DELETE FROM caption_presets WHERE id = ?1", params![id])?;
        Ok(changed > 0)
    }

    pub fn update_clip_render_state(
        &self,
        clip_id: &str,
        render_status: &str,
        render_path: Option<&str>,
    ) -> anyhow::Result<()> {
        let conn = self.conn.lock().expect("db lock poisoned");
        conn.execute(
            "UPDATE clips
             SET render_status = ?2,
                 render_path = COALESCE(?3, render_path)
             WHERE id = ?1",
            params![clip_id, render_status, render_path],
        )?;
        Ok(())
    }

    pub fn get_job(&self, job_id: &str) -> anyhow::Result<Option<Job>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, project_id, clip_id, type, status, progress,
                    message, error, created_at, updated_at
             FROM jobs
             WHERE id = ?1",
        )?;
        let job = stmt
            .query_row(params![job_id], |row| {
                Ok(Job {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    clip_id: row.get(2)?,
                    job_type: row.get(3)?,
                    status: row.get(4)?,
                    progress: row.get(5)?,
                    message: row.get(6)?,
                    error: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .optional()?;
        Ok(job)
    }

    pub fn find_active_project_job(
        &self,
        project_id: &str,
        job_type: &str,
    ) -> anyhow::Result<Option<Job>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, project_id, clip_id, type, status, progress,
                    message, error, created_at, updated_at
             FROM jobs
             WHERE project_id = ?1
               AND type = ?2
               AND status IN ('queued', 'running')
             ORDER BY created_at DESC
             LIMIT 1",
        )?;
        let job = stmt
            .query_row(params![project_id, job_type], |row| {
                Ok(Job {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    clip_id: row.get(2)?,
                    job_type: row.get(3)?,
                    status: row.get(4)?,
                    progress: row.get(5)?,
                    message: row.get(6)?,
                    error: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .optional()?;
        Ok(job)
    }

    pub fn find_active_clip_render_job(
        &self,
        project_id: &str,
        clip_id: &str,
    ) -> anyhow::Result<Option<Job>> {
        let conn = self.conn.lock().expect("db lock poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, project_id, clip_id, type, status, progress,
                    message, error, created_at, updated_at
             FROM jobs
             WHERE project_id = ?1
               AND clip_id = ?2
               AND type = 'render'
               AND status IN ('queued', 'running')
             ORDER BY created_at DESC
             LIMIT 1",
        )?;
        let job = stmt
            .query_row(params![project_id, clip_id], |row| {
                Ok(Job {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    clip_id: row.get(2)?,
                    job_type: row.get(3)?,
                    status: row.get(4)?,
                    progress: row.get(5)?,
                    message: row.get(6)?,
                    error: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .optional()?;
        Ok(job)
    }
}

fn map_clip(row: &rusqlite::Row<'_>) -> rusqlite::Result<Clip> {
    let layout_raw: String = row.get(9)?;
    let caption_raw: String = row.get(10)?;
    let layout_config: LayoutConfig = serde_json::from_str(&layout_raw).unwrap_or_default();
    let caption_config: CaptionConfig = serde_json::from_str(&caption_raw).unwrap_or_default();
    Ok(Clip {
        id: row.get(0)?,
        project_id: row.get(1)?,
        order_index: row.get(2)?,
        title: row.get(3)?,
        description: row.get(15)?,
        start_sec: row.get(4)?,
        end_sec: row.get(5)?,
        hook_score: row.get(6)?,
        reason: row.get(7)?,
        source: row.get(8)?,
        layout_config,
        caption_config,
        words_override_json: row.get(11)?,
        render_status: row.get(12)?,
        render_path: row.get(13)?,
        created_at: row.get(14)?,
    })
}

fn map_project(row: &rusqlite::Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        title: row.get(1)?,
        source_type: row.get(2)?,
        source_url: row.get(3)?,
        media_path: row.get(4)?,
        width: row.get(5)?,
        height: row.get(6)?,
        fps: row.get(7)?,
        duration_sec: row.get(8)?,
        heatmap_json: row.get(9)?,
        transcript_path: row.get(10)?,
        status: row.get(11)?,
        created_at: row.get(12)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_and_job_crud_with_cascade_delete() {
        let db = Db::open_in_memory().unwrap();
        let proj = Project {
            id: "proj-1".into(),
            title: "Test Stream".into(),
            source_type: "local".into(),
            source_url: None,
            media_path: "E:\\tmp\\video.mp4".into(),
            width: 0,
            height: 0,
            fps: 0.0,
            duration_sec: 0.0,
            heatmap_json: None,
            transcript_path: None,
            status: "ingesting".into(),
            created_at: "2026-11-27T10:00:00Z".into(),
        };
        db.insert_project(&proj).unwrap();
        assert_eq!(db.list_projects().unwrap().len(), 1);

        let job = Job {
            id: "job-1".into(),
            project_id: "proj-1".into(),
            clip_id: None,
            job_type: "ingest".into(),
            status: "queued".into(),
            progress: 0.0,
            message: Some("Starting".into()),
            error: None,
            created_at: "2026-11-27T10:00:00Z".into(),
            updated_at: "2026-11-27T10:00:00Z".into(),
        };
        db.insert_job(&job).unwrap();
        db.update_job("job-1", "done", 1.0, Some("Ready"), None, "2026-11-27T10:00:05Z")
            .unwrap();
        assert_eq!(db.list_jobs(10).unwrap()[0].status, "done");

        db.update_project_ingest_result(
            "proj-1",
            Some("Updated Title"),
            "E:\\tmp\\video.mp4",
            1920,
            1080,
            60.0,
            125.5,
            None,
            "ready",
        )
        .unwrap();
        let got = db.get_project("proj-1").unwrap().unwrap();
        assert_eq!(got.title, "Updated Title");
        assert_eq!(got.width, 1920);
        assert_eq!(got.status, "ready");

        assert!(db.delete_project("proj-1").unwrap());
        assert!(db.get_project("proj-1").unwrap().is_none());
        assert!(db.list_jobs(10).unwrap().is_empty());
    }

    #[test]
    fn unlimited_clips_crud_and_bulk_apply() {
        let db = Db::open_in_memory().unwrap();
        let proj = Project {
            id: "proj-unlim".into(),
            title: "VOD".into(),
            source_type: "local".into(),
            source_url: None,
            media_path: "vod.mp4".into(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            duration_sec: 3600.0,
            heatmap_json: None,
            transcript_path: None,
            status: "ready".into(),
            created_at: "2026-11-27T10:00:00Z".into(),
        };
        db.insert_project(&proj).unwrap();

        for i in 0..25 {
            let clip = Clip {
                id: format!("clip-{i}"),
                project_id: "proj-unlim".into(),
                order_index: i,
                title: format!("Moment {i}"),
                description: Some(format!("Short desc {i} #shorts")),
                start_sec: i as f64 * 45.0,
                end_sec: i as f64 * 45.0 + 30.0,
                hook_score: Some(80.0),
                reason: Some("test".into()),
                source: "heuristic".into(),
                layout_config: LayoutConfig::default(),
                caption_config: CaptionConfig::default(),
                words_override_json: None,
                render_status: "idle".into(),
                render_path: None,
                created_at: "2026-11-27T10:00:00Z".into(),
            };
            db.insert_clip(&clip).unwrap();
        }
        assert_eq!(db.list_clips("proj-unlim").unwrap().len(), 25);
        assert_eq!(db.next_clip_order_index("proj-unlim").unwrap(), 25);

        let patched = db
            .update_clip(
                "clip-0",
                &ClipPatch {
                    title: Some("Edited Clip 0".into()),
                    description: Some("Updated viral shorts desc #shorts".into()),
                    start_sec: Some(2.0),
                    end_sec: Some(32.0),
                    ..Default::default()
                },
            )
            .unwrap()
            .unwrap();
        assert_eq!(patched.title, "Edited Clip 0");
        assert_eq!(
            patched.description.as_deref(),
            Some("Updated viral shorts desc #shorts")
        );

        let mut custom_layout = LayoutConfig::default();
        custom_layout.split_ratio = 0.42;
        let count = db
            .bulk_apply_layout("proj-unlim", None, Some(&custom_layout), None)
            .unwrap();
        assert_eq!(count, 25);
        assert_eq!(
            db.get_clip("clip-12").unwrap().unwrap().layout_config.split_ratio,
            0.42
        );

        assert!(db.delete_clip("clip-5").unwrap());
        assert_eq!(db.list_clips("proj-unlim").unwrap().len(), 24);
    }

    #[test]
    fn layout_and_caption_presets_crud() {
        let db = Db::open_in_memory().unwrap();
        let mut lc = LayoutConfig::default();
        lc.split_ratio = 0.40;
        let lp = LayoutPreset {
            id: "lp-1".into(),
            name: "Valorant Top-Right".into(),
            layout_config: lc,
            created_at: "2026-11-27T11:00:00Z".into(),
        };
        db.insert_layout_preset(&lp).unwrap();
        let lps = db.list_layout_presets().unwrap();
        assert_eq!(lps.len(), 1);
        assert_eq!(lps[0].layout_config.split_ratio, 0.40);
        assert!(db.delete_layout_preset("lp-1").unwrap());
        assert!(db.list_layout_presets().unwrap().is_empty());

        let mut cc = CaptionConfig::default();
        cc.font_size = 82;
        let cp = CaptionPreset {
            id: "cp-1".into(),
            name: "Big Yellow Pop".into(),
            caption_config: cc,
            created_at: "2026-11-27T11:00:00Z".into(),
        };
        db.insert_caption_preset(&cp).unwrap();
        let cps = db.list_caption_presets().unwrap();
        assert_eq!(cps.len(), 1);
        assert_eq!(cps[0].caption_config.font_size, 82);
        assert!(db.delete_caption_preset("cp-1").unwrap());
        assert!(db.list_caption_presets().unwrap().is_empty());
    }

    #[test]
    fn bulk_delete_clips_and_clear_finished_jobs() {
        let db = Db::open_in_memory().unwrap();
        let proj = Project {
            id: "proj-bulk".into(),
            title: "Bulk Test".into(),
            source_type: "local".into(),
            source_url: None,
            media_path: "vod.mp4".into(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            duration_sec: 120.0,
            heatmap_json: None,
            transcript_path: None,
            status: "ready".into(),
            created_at: "2026-11-27T12:00:00Z".into(),
        };
        db.insert_project(&proj).unwrap();

        for i in 0..3 {
            let clip = Clip {
                id: format!("c-{i}"),
                project_id: "proj-bulk".into(),
                order_index: i,
                title: format!("Clip {i}"),
                description: None,
                start_sec: i as f64 * 10.0,
                end_sec: i as f64 * 10.0 + 8.0,
                hook_score: None,
                reason: None,
                source: "manual".into(),
                layout_config: LayoutConfig::default(),
                caption_config: CaptionConfig::default(),
                words_override_json: None,
                render_status: "done".into(),
                render_path: Some(format!("render_{i}.mp4")),
                created_at: "2026-11-27T12:00:00Z".into(),
            };
            db.insert_clip(&clip).unwrap();
        }

        let (del_sel, paths_sel) = db
            .delete_clips_bulk("proj-bulk", Some(&["c-0".into(), "c-2".into()]))
            .unwrap();
        assert_eq!(del_sel, 2);
        assert_eq!(paths_sel, vec!["render_0.mp4", "render_2.mp4"]);
        assert_eq!(db.list_clips("proj-bulk").unwrap().len(), 1);

        let (del_all, paths_all) = db.delete_clips_bulk("proj-bulk", None).unwrap();
        assert_eq!(del_all, 1);
        assert_eq!(paths_all, vec!["render_1.mp4"]);
        assert!(db.list_clips("proj-bulk").unwrap().is_empty());

        for (id, jtype, status) in [
            ("j-r-done", "render", "done"),
            ("j-r-run", "render", "running"),
            ("j-t-done", "transcribe", "done"),
            ("j-t-q", "transcribe", "queued"),
        ] {
            db.insert_job(&Job {
                id: id.into(),
                project_id: "proj-bulk".into(),
                clip_id: None,
                job_type: jtype.into(),
                status: status.into(),
                progress: 1.0,
                message: None,
                error: None,
                created_at: "2026-11-27T12:00:00Z".into(),
                updated_at: "2026-11-27T12:00:00Z".into(),
            })
            .unwrap();
        }

        assert_eq!(db.clear_finished_jobs(Some("render")).unwrap(), 1);
        assert_eq!(db.list_jobs(10).unwrap().len(), 3);
        assert_eq!(db.clear_finished_jobs(None).unwrap(), 1);
        let remaining = db.list_jobs(10).unwrap();
        assert_eq!(remaining.len(), 2);
        assert!(remaining.iter().all(|j| j.status == "running" || j.status == "queued"));

        db.insert_clip(&Clip {
            id: "c-done".into(),
            project_id: "proj-bulk".into(),
            order_index: 0,
            title: "Done".into(),
            description: None,
            start_sec: 0.0,
            end_sec: 5.0,
            hook_score: None,
            reason: None,
            source: "manual".into(),
            layout_config: LayoutConfig::default(),
            caption_config: CaptionConfig::default(),
            words_override_json: None,
            render_status: "done".into(),
            render_path: Some("ok.mp4".into()),
            created_at: "2026-11-27T12:00:00Z".into(),
        })
        .unwrap();
        db.insert_clip(&Clip {
            id: "c-stuck".into(),
            project_id: "proj-bulk".into(),
            order_index: 1,
            title: "Stuck".into(),
            description: None,
            start_sec: 5.0,
            end_sec: 10.0,
            hook_score: None,
            reason: None,
            source: "manual".into(),
            layout_config: LayoutConfig::default(),
            caption_config: CaptionConfig::default(),
            words_override_json: None,
            render_status: "rendering".into(),
            render_path: None,
            created_at: "2026-11-27T12:00:00Z".into(),
        })
        .unwrap();

        let fixed = db.recover_interrupted_jobs().unwrap();
        assert_eq!(fixed, 3);
        assert_eq!(db.get_clip("c-done").unwrap().unwrap().render_status, "done");
        assert_eq!(db.get_clip("c-stuck").unwrap().unwrap().render_status, "idle");
        let jobs_after = db.list_jobs(10).unwrap();
        assert!(jobs_after.iter().all(|j| j.status == "error"));
    }

    #[test]
    fn active_job_lookup_prevents_duplicate_enqueue() {
        let db = Db::open_in_memory().unwrap();
        db.insert_project(&Project {
            id: "proj-dup".into(),
            title: "Dup Test".into(),
            source_type: "local".into(),
            source_url: None,
            media_path: "vod.mp4".into(),
            width: 1920,
            height: 1080,
            fps: 30.0,
            duration_sec: 60.0,
            heatmap_json: None,
            transcript_path: None,
            status: "ready".into(),
            created_at: "2026-11-28T10:00:00Z".into(),
        })
        .unwrap();

        assert!(db
            .find_active_project_job("proj-dup", "transcribe")
            .unwrap()
            .is_none());
        assert!(db
            .find_active_clip_render_job("proj-dup", "clip-1")
            .unwrap()
            .is_none());

        db.insert_job(&Job {
            id: "j-tr".into(),
            project_id: "proj-dup".into(),
            clip_id: None,
            job_type: "transcribe".into(),
            status: "queued".into(),
            progress: 0.0,
            message: None,
            error: None,
            created_at: "2026-11-28T10:00:01Z".into(),
            updated_at: "2026-11-28T10:00:01Z".into(),
        })
        .unwrap();
        db.insert_job(&Job {
            id: "j-ren".into(),
            project_id: "proj-dup".into(),
            clip_id: Some("clip-1".into()),
            job_type: "render".into(),
            status: "running".into(),
            progress: 0.4,
            message: None,
            error: None,
            created_at: "2026-11-28T10:00:02Z".into(),
            updated_at: "2026-11-28T10:00:02Z".into(),
        })
        .unwrap();

        assert_eq!(
            db.find_active_project_job("proj-dup", "transcribe")
                .unwrap()
                .unwrap()
                .id,
            "j-tr"
        );
        assert_eq!(
            db.find_active_clip_render_job("proj-dup", "clip-1")
                .unwrap()
                .unwrap()
                .id,
            "j-ren"
        );

        db.update_job("j-tr", "done", 1.0, None, None, "2026-11-28T10:00:10Z")
            .unwrap();
        db.update_job("j-ren", "cancelled", 0.4, None, None, "2026-11-28T10:00:11Z")
            .unwrap();

        assert!(db
            .find_active_project_job("proj-dup", "transcribe")
            .unwrap()
            .is_none());
        assert!(db
            .find_active_clip_render_job("proj-dup", "clip-1")
            .unwrap()
            .is_none());
    }
}
