use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProposedFileDiff {
    pub path: String,
    pub relative_path: String,
    pub original_content: String,
    pub proposed_content: String,
    pub has_changes: bool,
    pub unified_diff: String,
}

pub fn compute_unified_diff(path: &str, original: &str, proposed: &str) -> String {
    if original == proposed {
        return String::new();
    }

    let orig_lines: Vec<&str> = original.lines().collect();
    let prop_lines: Vec<&str> = proposed.lines().collect();

    let mut prefix = 0usize;
    let min_len = orig_lines.len().min(prop_lines.len());
    while prefix < min_len && orig_lines[prefix] == prop_lines[prefix] {
        prefix += 1;
    }

    let mut suffix = 0usize;
    while suffix < min_len.saturating_sub(prefix)
        && orig_lines[orig_lines.len() - 1 - suffix] == prop_lines[prop_lines.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let context = 3usize;
    let hunk_orig_start = prefix.saturating_sub(context);
    let hunk_orig_end = (orig_lines.len() - suffix + context).min(orig_lines.len());
    let hunk_prop_start = prefix.saturating_sub(context);
    let hunk_prop_end = (prop_lines.len() - suffix + context).min(prop_lines.len());

    let orig_count = hunk_orig_end - hunk_orig_start;
    let prop_count = hunk_prop_end - hunk_prop_start;

    let mut out = String::new();
    out.push_str(&format!("--- a/{}\n", path));
    out.push_str(&format!("+++ b/{}\n", path));
    out.push_str(&format!(
        "@@ -{},{} +{},{} @@\n",
        if orig_count == 0 {
            hunk_orig_start
        } else {
            hunk_orig_start + 1
        },
        orig_count,
        if prop_count == 0 {
            hunk_prop_start
        } else {
            hunk_prop_start + 1
        },
        prop_count
    ));

    for line in &orig_lines[hunk_orig_start..prefix] {
        out.push(' ');
        out.push_str(line);
        out.push('\n');
    }

    let removed_end = orig_lines.len() - suffix;
    for line in &orig_lines[prefix..removed_end] {
        out.push('-');
        out.push_str(line);
        out.push('\n');
    }

    let added_end = prop_lines.len() - suffix;
    for line in &prop_lines[prefix..added_end] {
        out.push('+');
        out.push_str(line);
        out.push('\n');
    }

    for line in &orig_lines[removed_end..hunk_orig_end] {
        out.push(' ');
        out.push_str(line);
        out.push('\n');
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unified_diff_empty_when_identical() {
        let src = "fn view() {\n    text(\"Hello\")\n}\n";
        assert_eq!(compute_unified_diff("ui_generated.rs", src, src), "");
    }

    #[test]
    fn unified_diff_captures_changed_line_with_context() {
        let orig = "line1\nline2\nline3\nold_val\nline5\nline6\n";
        let prop = "line1\nline2\nline3\nnew_val\nline5\nline6\n";
        let diff = compute_unified_diff("ui_generated.rs", orig, prop);
        assert!(diff.contains("--- a/ui_generated.rs"));
        assert!(diff.contains("+++ b/ui_generated.rs"));
        assert!(diff.contains("-old_val"));
        assert!(diff.contains("+new_val"));
        assert!(diff.contains(" line3"));
        assert!(diff.contains(" line5"));
    }
}
