use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

const MAX_SYNC_HISTORY_PER_DOC: usize = 50;

fn strip_windows_verbatim(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(rest) = raw
        .strip_prefix(r"\\?\UNC\")
        .or_else(|| raw.strip_prefix(r"\\?\unc\"))
    {
        PathBuf::from(format!(r"\\{}", rest))
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let stripped = strip_windows_verbatim(path);
    let mut out = PathBuf::new();
    for component in stripped.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push(component.as_os_str());
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn canonicalize_with_ancestor(path: &Path) -> PathBuf {
    let stripped = strip_windows_verbatim(path);
    if let Ok(canon) = stripped.canonicalize() {
        return strip_windows_verbatim(&canon);
    }
    let mut remaining = Vec::new();
    let mut cursor = stripped.as_path();
    while !cursor.exists() {
        if let Some(name) = cursor.file_name() {
            remaining.push(name.to_os_string());
        } else {
            break;
        }
        match cursor.parent() {
            Some(parent) => cursor = parent,
            None => break,
        }
    }
    let mut resolved = cursor
        .canonicalize()
        .map(|p| strip_windows_verbatim(&p))
        .unwrap_or_else(|_| normalize_lexical(cursor));
    for part in remaining.into_iter().rev() {
        resolved.push(part);
    }
    strip_windows_verbatim(&resolved)
}

fn path_starts_with_ci(candidate: &Path, base: &Path) -> bool {
    if cfg!(windows) {
        let mut c_iter = candidate.components();
        for b_comp in base.components() {
            match c_iter.next() {
                Some(c_comp) => {
                    if !c_comp
                        .as_os_str()
                        .to_string_lossy()
                        .eq_ignore_ascii_case(&b_comp.as_os_str().to_string_lossy())
                    {
                        return false;
                    }
                }
                None => return false,
            }
        }
        true
    } else {
        candidate.starts_with(base)
    }
}

pub fn validate_snapshot_path(doc_key: &str, file_path: &str) -> Result<(), String> {
    if file_path.trim().is_empty() {
        return Err("Snapshot file path cannot be empty".to_string());
    }
    if file_path.split(['/', '\\']).any(|seg| seg == "..") {
        return Err(format!(
            "Snapshot file path '{}' contains forbidden parent traversal",
            file_path
        ));
    }
    let target = strip_windows_verbatim(Path::new(file_path));
    if target
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(format!(
            "Snapshot file path '{}' contains forbidden parent traversal",
            file_path
        ));
    }

    let doc_path = strip_windows_verbatim(Path::new(doc_key));
    let root_opt = if doc_path.is_dir() {
        Some(doc_path.as_path())
    } else {
        doc_path.parent().filter(|p| !p.as_os_str().is_empty())
    };

    if let Some(root) = root_opt {
        let abs_root = if root.is_absolute() {
            normalize_lexical(root)
        } else if let Ok(cwd) = std::env::current_dir() {
            normalize_lexical(&strip_windows_verbatim(&cwd).join(root))
        } else {
            normalize_lexical(root)
        };
        let joined = if target.is_absolute() {
            target
        } else {
            abs_root.join(&target)
        };
        let abs_target = normalize_lexical(&joined);
        if abs_root.exists() {
            let canon_root = abs_root
                .canonicalize()
                .map(|p| strip_windows_verbatim(&p))
                .unwrap_or_else(|_| abs_root.clone());
            let canon_target = canonicalize_with_ancestor(&abs_target);
            if !path_starts_with_ci(&canon_target, &canon_root) {
                return Err(format!(
                    "Snapshot file path '{}' escapes workspace root '{}'",
                    file_path,
                    root.display()
                ));
            }
        } else if !path_starts_with_ci(&abs_target, &abs_root) {
            return Err(format!(
                "Snapshot file path '{}' escapes workspace root '{}'",
                file_path,
                root.display()
            ));
        }
    }

    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncHistoryFileSnapshot {
    pub path: String,
    pub before: Option<String>,
    pub after: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncHistoryEntry {
    pub id: u64,
    pub summary: String,
    pub rux_before: String,
    pub rux_after: String,
    pub files: Vec<SyncHistoryFileSnapshot>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncHistoryOutcome {
    pub applied: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rux_content: Option<String>,
    #[serde(default)]
    pub restored_files: Vec<String>,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[derive(Debug, Default)]
struct DocumentHistoryStacks {
    undo_stack: Vec<SyncHistoryEntry>,
    redo_stack: Vec<SyncHistoryEntry>,
}

#[derive(Debug, Default)]
pub struct SyncHistoryManager {
    next_id: u64,
    stacks: HashMap<String, DocumentHistoryStacks>,
    last_synced_rux: HashMap<String, String>,
}

impl SyncHistoryManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn last_rux(&self, doc_key: &str) -> Option<&str> {
        self.last_synced_rux.get(doc_key).map(String::as_str)
    }

    pub fn peek_undo_paths(&self, doc_key: &str) -> Vec<String> {
        self.stacks
            .get(doc_key)
            .and_then(|s| s.undo_stack.last())
            .map(|e| e.files.iter().map(|f| f.path.clone()).collect())
            .unwrap_or_default()
    }

    pub fn peek_redo_paths(&self, doc_key: &str) -> Vec<String> {
        self.stacks
            .get(doc_key)
            .and_then(|s| s.redo_stack.last())
            .map(|e| e.files.iter().map(|f| f.path.clone()).collect())
            .unwrap_or_default()
    }

    pub fn try_record(
        &mut self,
        doc_key: &str,
        summary: String,
        rux_before: String,
        rux_after: String,
        files: Vec<SyncHistoryFileSnapshot>,
    ) -> Result<u64, String> {
        for file in &files {
            validate_snapshot_path(doc_key, &file.path)?;
        }
        Ok(self.record(doc_key, summary, rux_before, rux_after, files))
    }

    pub fn record(
        &mut self,
        doc_key: &str,
        summary: String,
        rux_before: String,
        rux_after: String,
        files: Vec<SyncHistoryFileSnapshot>,
    ) -> u64 {
        let id = self.next_id + 1;
        self.next_id = id;
        self.last_synced_rux
            .insert(doc_key.to_string(), rux_after.clone());
        let stack = self.stacks.entry(doc_key.to_string()).or_default();
        if stack.undo_stack.len() >= MAX_SYNC_HISTORY_PER_DOC {
            stack.undo_stack.remove(0);
        }
        stack.undo_stack.push(SyncHistoryEntry {
            id,
            summary,
            rux_before,
            rux_after,
            files,
        });
        stack.redo_stack.clear();
        id
    }

    pub fn can_undo(&self, doc_key: &str) -> bool {
        self.stacks
            .get(doc_key)
            .map(|s| !s.undo_stack.is_empty())
            .unwrap_or(false)
    }

    pub fn can_redo(&self, doc_key: &str) -> bool {
        self.stacks
            .get(doc_key)
            .map(|s| !s.redo_stack.is_empty())
            .unwrap_or(false)
    }

    pub fn undo(&mut self, doc_key: &str) -> Result<SyncHistoryOutcome, String> {
        let Some(stack) = self.stacks.get_mut(doc_key) else {
            return Ok(SyncHistoryOutcome {
                applied: false,
                summary: None,
                rux_content: None,
                restored_files: Vec::new(),
                can_undo: false,
                can_redo: false,
            });
        };

        let Some(entry) = stack.undo_stack.pop() else {
            return Ok(SyncHistoryOutcome {
                applied: false,
                summary: None,
                rux_content: None,
                restored_files: Vec::new(),
                can_undo: false,
                can_redo: !stack.redo_stack.is_empty(),
            });
        };

        for file in &entry.files {
            if let Err(err) = validate_snapshot_path(doc_key, &file.path) {
                stack.undo_stack.push(entry);
                return Err(err);
            }
        }

        let mut restored_files = Vec::new();
        for file in &entry.files {
            let target = Path::new(&file.path);
            match &file.before {
                Some(prev_content) => {
                    if let Some(parent) = target.parent() {
                        if !parent.exists() {
                            fs::create_dir_all(parent).map_err(|e| {
                                format!("Failed to create dir for {}: {}", file.path, e)
                            })?;
                        }
                    }
                    fs::write(target, prev_content)
                        .map_err(|e| format!("Failed to restore {}: {}", file.path, e))?;
                    restored_files.push(file.path.clone());
                }
                None => {
                    if target.exists() {
                        fs::remove_file(target)
                            .map_err(|e| format!("Failed to remove {}: {}", file.path, e))?;
                        restored_files.push(file.path.clone());
                    }
                }
            }
        }

        let summary = entry.summary.clone();
        let rux_content = entry.rux_before.clone();
        self.last_synced_rux
            .insert(doc_key.to_string(), rux_content.clone());
        stack.redo_stack.push(entry);

        Ok(SyncHistoryOutcome {
            applied: true,
            summary: Some(summary),
            rux_content: Some(rux_content),
            restored_files,
            can_undo: !stack.undo_stack.is_empty(),
            can_redo: !stack.redo_stack.is_empty(),
        })
    }

    pub fn redo(&mut self, doc_key: &str) -> Result<SyncHistoryOutcome, String> {
        let Some(stack) = self.stacks.get_mut(doc_key) else {
            return Ok(SyncHistoryOutcome {
                applied: false,
                summary: None,
                rux_content: None,
                restored_files: Vec::new(),
                can_undo: false,
                can_redo: false,
            });
        };

        let Some(entry) = stack.redo_stack.pop() else {
            return Ok(SyncHistoryOutcome {
                applied: false,
                summary: None,
                rux_content: None,
                restored_files: Vec::new(),
                can_undo: !stack.undo_stack.is_empty(),
                can_redo: false,
            });
        };

        for file in &entry.files {
            if let Err(err) = validate_snapshot_path(doc_key, &file.path) {
                stack.redo_stack.push(entry);
                return Err(err);
            }
        }

        let mut restored_files = Vec::new();
        for file in &entry.files {
            let target = Path::new(&file.path);
            if let Some(parent) = target.parent() {
                if !parent.exists() {
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("Failed to create dir for {}: {}", file.path, e))?;
                }
            }
            fs::write(target, &file.after)
                .map_err(|e| format!("Failed to reapply {}: {}", file.path, e))?;
            restored_files.push(file.path.clone());
        }

        let summary = entry.summary.clone();
        let rux_content = entry.rux_after.clone();
        self.last_synced_rux
            .insert(doc_key.to_string(), rux_content.clone());
        stack.undo_stack.push(entry);

        Ok(SyncHistoryOutcome {
            applied: true,
            summary: Some(summary),
            rux_content: Some(rux_content),
            restored_files,
            can_undo: !stack.undo_stack.is_empty(),
            can_redo: !stack.redo_stack.is_empty(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_history_atomically_undoes_and_redoes_files() {
        let dir = std::env::temp_dir().join(format!(
            "ruxel_sync_hist_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let ui_path = dir.join("ui_generated.rs");
        let new_file_path = dir.join("extra.rs");
        fs::write(&ui_path, "fn view() { /* v1 */ }").unwrap();

        let doc_key = dir.join("app.rux").to_string_lossy().to_string();
        let mut manager = SyncHistoryManager::new();
        manager
            .try_record(
                &doc_key,
                "Update label".to_string(),
                "{\"v\":1}".to_string(),
                "{\"v\":2}".to_string(),
                vec![
                    SyncHistoryFileSnapshot {
                        path: ui_path.to_string_lossy().to_string(),
                        before: Some("fn view() { /* v1 */ }".to_string()),
                        after: "fn view() { /* v2 */ }".to_string(),
                    },
                    SyncHistoryFileSnapshot {
                        path: new_file_path.to_string_lossy().to_string(),
                        before: None,
                        after: "pub const NEW: u32 = 1;".to_string(),
                    },
                ],
            )
            .unwrap();
        fs::write(&ui_path, "fn view() { /* v2 */ }").unwrap();
        fs::write(&new_file_path, "pub const NEW: u32 = 1;").unwrap();

        let undo_res = manager.undo(&doc_key).unwrap();
        assert!(undo_res.applied);
        assert_eq!(undo_res.rux_content.as_deref(), Some("{\"v\":1}"));
        assert_eq!(
            fs::read_to_string(&ui_path).unwrap(),
            "fn view() { /* v1 */ }"
        );
        assert!(!new_file_path.exists());
        assert!(!undo_res.can_undo);
        assert!(undo_res.can_redo);

        let redo_res = manager.redo(&doc_key).unwrap();
        assert!(redo_res.applied);
        assert_eq!(redo_res.rux_content.as_deref(), Some("{\"v\":2}"));
        assert_eq!(
            fs::read_to_string(&ui_path).unwrap(),
            "fn view() { /* v2 */ }"
        );
        assert_eq!(
            fs::read_to_string(&new_file_path).unwrap(),
            "pub const NEW: u32 = 1;"
        );
        assert!(redo_res.can_undo);
        assert!(!redo_res.can_redo);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_history_tracks_last_rux_and_peeks_paths() {
        let dir = std::env::temp_dir().join(format!(
            "ruxel_sync_peek_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let doc_key = dir.join("a.rux").to_string_lossy().to_string();
        let ui_path = dir.join("ui_generated.rs").to_string_lossy().to_string();
        let mut manager = SyncHistoryManager::new();
        assert_eq!(manager.last_rux(&doc_key), None);
        assert!(manager.peek_undo_paths(&doc_key).is_empty());

        manager
            .try_record(
                &doc_key,
                "First".to_string(),
                "{\"v\":0}".to_string(),
                "{\"v\":1}".to_string(),
                vec![SyncHistoryFileSnapshot {
                    path: ui_path.clone(),
                    before: Some("v0".to_string()),
                    after: "v1".to_string(),
                }],
            )
            .unwrap();
        assert_eq!(manager.last_rux(&doc_key), Some("{\"v\":1}"));
        assert_eq!(manager.peek_undo_paths(&doc_key), vec![ui_path.clone()]);

        let undone = manager.undo(&doc_key).unwrap();
        assert!(undone.applied);
        assert_eq!(manager.last_rux(&doc_key), Some("{\"v\":0}"));
        assert_eq!(manager.peek_redo_paths(&doc_key), vec![ui_path]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_history_rejects_path_traversal_and_outside_root() {
        let dir = std::env::temp_dir().join(format!(
            "ruxel_sync_sec_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let other = std::env::temp_dir().join(format!(
            "ruxel_sync_other_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::create_dir_all(&other).unwrap();
        let doc_key = dir.join("app.rux").to_string_lossy().to_string();
        let mut manager = SyncHistoryManager::new();

        let traversal = manager.try_record(
            &doc_key,
            "Bad".to_string(),
            "{}".to_string(),
            "{}".to_string(),
            vec![SyncHistoryFileSnapshot {
                path: "../escape.rs".to_string(),
                before: None,
                after: "bad".to_string(),
            }],
        );
        assert!(traversal.is_err());

        let outside = manager.try_record(
            &doc_key,
            "BadAbs".to_string(),
            "{}".to_string(),
            "{}".to_string(),
            vec![SyncHistoryFileSnapshot {
                path: other.join("evil.rs").to_string_lossy().to_string(),
                before: None,
                after: "bad".to_string(),
            }],
        );
        assert!(outside.is_err());
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&other);
    }

    #[test]
    fn sync_history_handles_verbatim_prefix_mixed_separators_and_new_files() {
        let dir = std::env::temp_dir().join(format!(
            "ruxel_sync_verb_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let canon_dir = dir.canonicalize().unwrap();
        let doc_key = canon_dir.join("app.rux").to_string_lossy().to_string();
        let theme_target = dir.join("theme.rs").to_string_lossy().to_string();
        let mixed_router = format!("{}/src\\router.rs", dir.to_string_lossy());

        let mut manager = SyncHistoryManager::new();
        let res = manager.try_record(
            &doc_key,
            "Initial export".to_string(),
            "{}".to_string(),
            "{}".to_string(),
            vec![
                SyncHistoryFileSnapshot {
                    path: theme_target,
                    before: None,
                    after: "pub const OK: bool = true;".to_string(),
                },
                SyncHistoryFileSnapshot {
                    path: mixed_router,
                    before: None,
                    after: "pub enum AppScreen { Home }".to_string(),
                },
            ],
        );
        assert!(res.is_ok());
        assert!(validate_snapshot_path(&doc_key, r"src\..\escape.rs").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_history_enforces_max_capacity() {
        let mut manager = SyncHistoryManager::new();
        for i in 0..60 {
            manager.record(
                "doc.rux",
                format!("Step {}", i),
                format!("{}", i),
                format!("{}", i + 1),
                Vec::new(),
            );
        }
        let mut count = 0;
        while manager.undo("doc.rux").unwrap().applied {
            count += 1;
        }
        assert_eq!(count, MAX_SYNC_HISTORY_PER_DOC);
    }
}
