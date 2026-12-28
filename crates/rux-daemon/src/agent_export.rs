use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use rux_ast::document::{CanvasAnnotation, RuxDocument};
use rux_ast::ui_model::{UiDesignTokens, UiLayoutMetrics, UiModel};
use rux_ast::widget::WidgetNode;
use rux_codegen::TargetFramework;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentWireframeNode {
    pub id: String,
    pub widget_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
    pub layout: UiLayoutMetrics,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub props: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub events: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub bindings: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_branch: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub branches: BTreeMap<String, Vec<AgentWireframeNode>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<AgentWireframeNode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentActiveStateSummary {
    pub widget_id: String,
    pub condition: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_branch: Option<String>,
    pub available_branches: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentScreenSummary {
    pub id: String,
    pub name: String,
    pub route: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentWireframeExport {
    pub schema: String,
    pub app_name: String,
    pub target_framework: String,
    pub window: BTreeMap<String, f64>,
    pub design_tokens: UiDesignTokens,
    pub active_states: Vec<AgentActiveStateSummary>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub screens: Vec<AgentScreenSummary>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub prefabs: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub annotations: Vec<CanvasAnnotation>,
    pub hierarchy: AgentWireframeNode,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentWireframeBundle {
    pub json: String,
    pub compact_markdown: String,
    pub svg_snapshot: String,
    pub token_count_estimate: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ResolvedFeedbackPin {
    pub index: usize,
    pub id: String,
    pub widget_id: String,
    pub note: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widget_type: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub props: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<UiLayoutMetrics>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentFeedbackPromptResult {
    pub pin_count: usize,
    pub prompt: String,
    pub pins: Vec<ResolvedFeedbackPin>,
}

const MAX_EXPORT_DEPTH: usize = 64;

pub fn export_agent_wireframe(
    doc: &RuxDocument,
    framework: TargetFramework,
) -> AgentWireframeBundle {
    let model = UiModel::from_document(doc);
    let mut window = BTreeMap::new();
    window.insert("width".to_string(), doc.window.initial_width);
    window.insert("height".to_string(), doc.window.initial_height);

    let mut active_states = Vec::new();
    let hierarchy = node_to_wireframe(&doc.root, &mut active_states, 0);

    let screens = doc
        .screens
        .iter()
        .map(|s| AgentScreenSummary {
            id: s.id.clone(),
            name: s.name.clone(),
            route: s.route.clone(),
        })
        .collect();

    let prefabs = doc.components.keys().cloned().collect();

    let export = AgentWireframeExport {
        schema: "ruxel.agent_wireframe.v1".to_string(),
        app_name: model.app_name.clone(),
        target_framework: framework.id().to_string(),
        window,
        design_tokens: model.tokens.clone(),
        active_states,
        screens,
        prefabs,
        annotations: doc.annotations.clone(),
        hierarchy,
    };

    let json = serde_json::to_string_pretty(&export).unwrap_or_else(|_| "{}".to_string());
    let compact_markdown = render_compact_markdown(&export);
    let svg_snapshot = generate_wireframe_svg(doc);
    let token_count_estimate = json.len().div_ceil(4);

    AgentWireframeBundle {
        json,
        compact_markdown,
        svg_snapshot,
        token_count_estimate,
    }
}

pub fn build_agent_feedback_prompt(
    doc: &RuxDocument,
    source_dir: Option<&Path>,
    rux_path: Option<&str>,
    framework: TargetFramework,
) -> AgentFeedbackPromptResult {
    let active_pins: Vec<&CanvasAnnotation> =
        doc.annotations.iter().filter(|a| !a.resolved).collect();
    let model = UiModel::from_document(doc);

    let mut resolved = Vec::new();
    for (idx, pin) in active_pins.iter().enumerate() {
        let node = find_widget(&doc.root, &pin.widget_id);
        let (source_file, line) =
            locate_widget_source(source_dir, rux_path, &pin.widget_id, framework);
        resolved.push(ResolvedFeedbackPin {
            index: idx + 1,
            id: pin.id.clone(),
            widget_id: pin.widget_id.clone(),
            note: pin.note.clone(),
            category: pin.category.clone(),
            source_file,
            line,
            widget_type: node.map(|n| format!("{:?}", n.widget_type)),
            props: node.map(extract_compact_props).unwrap_or_default(),
            layout: node.map(UiLayoutMetrics::from_node),
        });
    }

    let palette = model.active_palette();
    let mut prompt = String::new();
    prompt.push_str(&format!(
        "# Ruxel Studio Feedback Prompt — {} ({})\n\n",
        model.app_name,
        framework.id()
    ));
    prompt.push_str(&format!(
        "Active design tokens: primary={}, surface={}, background={}, text={}, spacing.md={}px, radius.md={}px.\n\n",
        palette.primary,
        palette.surface,
        palette.background,
        palette.on_background,
        model.tokens.spacing.md,
        model.tokens.border_radii.md
    ));

    if resolved.is_empty() {
        prompt.push_str("No active feedback pins.\n");
    } else {
        prompt.push_str("## Requested UI Changes\n");
        for pin in &resolved {
            let loc = match (&pin.source_file, pin.line) {
                (Some(f), Some(l)) => format!("{}:{}", f, l),
                (Some(f), None) => f.clone(),
                _ => "unspecified".to_string(),
            };
            let cat = pin.category.as_deref().unwrap_or("general");
            prompt.push_str(&format!(
                "{}. `[{}]` **{}** (`{}` at `{}`): {}\n",
                pin.index,
                cat,
                pin.widget_id,
                pin.widget_type.as_deref().unwrap_or("unknown"),
                loc,
                pin.note
            ));
        }
        prompt.push_str("\n## Structured Pin Context (JSON)\n```json\n");
        prompt.push_str(
            &serde_json::to_string_pretty(&resolved).unwrap_or_else(|_| "[]".to_string()),
        );
        prompt.push_str("\n```\n");
    }

    AgentFeedbackPromptResult {
        pin_count: resolved.len(),
        prompt,
        pins: resolved,
    }
}

fn node_to_wireframe(
    node: &WidgetNode,
    active_states: &mut Vec<AgentActiveStateSummary>,
    depth: usize,
) -> AgentWireframeNode {
    if !node.branches.is_empty() {
        active_states.push(AgentActiveStateSummary {
            widget_id: node.id.clone(),
            condition: node
                .properties
                .condition
                .clone()
                .unwrap_or_else(|| "condition".to_string()),
            active_branch: node.active_branch.clone(),
            available_branches: node.branches.iter().map(|b| b.label.clone()).collect(),
        });
    }

    let props = extract_compact_props(node);
    let mut events = BTreeMap::new();
    if let Some(ref e) = node.events.on_click {
        events.insert(
            "on_click".to_string(),
            e.navigate_to
                .as_ref()
                .map(|t| format!("navigate:{}", t))
                .unwrap_or_else(|| e.handler_name.clone()),
        );
    }
    if let Some(ref nav) = node.events.navigate {
        events.insert("navigate".to_string(), nav.clone());
    }
    if let Some(ref e) = node.events.on_change {
        events.insert("on_change".to_string(), e.handler_name.clone());
    }
    if let Some(ref e) = node.events.on_submit {
        events.insert("on_submit".to_string(), e.handler_name.clone());
    }

    let mut bindings = BTreeMap::new();
    if let Some(ref v) = node.bindings.value {
        bindings.insert("value".to_string(), v.clone());
    }
    if let Some(ref v) = node.bindings.items {
        bindings.insert("items".to_string(), v.clone());
    }
    if let Some(ref v) = node.bindings.selected {
        bindings.insert("selected".to_string(), v.clone());
    }

    let mut branches = BTreeMap::new();
    let children = if depth < MAX_EXPORT_DEPTH {
        for branch in &node.branches {
            let b_children = branch
                .children
                .iter()
                .map(|c| node_to_wireframe(c, active_states, depth + 1))
                .collect();
            branches.insert(branch.id.clone(), b_children);
        }
        node.children
            .iter()
            .map(|c| node_to_wireframe(c, active_states, depth + 1))
            .collect()
    } else {
        Vec::new()
    };

    AgentWireframeNode {
        id: node.id.clone(),
        widget_type: format!("{:?}", node.widget_type),
        slot: node.slot.clone(),
        layout: UiLayoutMetrics::from_node(node),
        props,
        events,
        bindings,
        active_branch: node.active_branch.clone(),
        branches,
        children,
    }
}

fn extract_compact_props(node: &WidgetNode) -> BTreeMap<String, String> {
    let mut props = BTreeMap::new();
    if let Some(ref t) = node.properties.text {
        props.insert("text".to_string(), t.to_string());
    }
    if let Some(ref p) = node.properties.placeholder {
        props.insert("placeholder".to_string(), p.to_string());
    }
    if let Some(ref c) = node.properties.background_color {
        props.insert("background_color".to_string(), c.clone());
    }
    if let Some(ref c) = node.properties.text_color {
        props.insert("text_color".to_string(), c.clone());
    }
    if let Some(s) = node.properties.font_size {
        props.insert("font_size".to_string(), format!("{}", s));
    }
    if let Some(ref s) = node.properties.style {
        props.insert("style".to_string(), s.clone());
    }
    if let Some(ref c) = node.properties.condition {
        props.insert("condition".to_string(), c.clone());
    }
    if let Some(ref c) = node.properties.custom_type {
        props.insert("custom_type".to_string(), c.clone());
    }
    if let Some(ref t) = node.properties.spacing_token {
        props.insert("spacing_token".to_string(), t.clone());
    }
    if let Some(ref t) = node.properties.padding_token {
        props.insert("padding_token".to_string(), t.clone());
    }
    if let Some(ref t) = node.properties.radius_token {
        props.insert("radius_token".to_string(), t.clone());
    }
    props
}

fn render_compact_markdown(export: &AgentWireframeExport) -> String {
    let mut md = String::new();
    md.push_str(&format!(
        "# {} ({})\n\n",
        export.app_name, export.target_framework
    ));
    let palette = export.design_tokens.active_palette();
    md.push_str(&format!(
        "- Primary: `{}` | Surface: `{}` | Background: `{}` | Spacing md: `{}px`\n",
        palette.primary, palette.surface, palette.background, export.design_tokens.spacing.md
    ));
    if !export.prefabs.is_empty() {
        md.push_str(&format!("- Prefabs: {}\n", export.prefabs.join(", ")));
    }
    if !export.screens.is_empty() {
        let names: Vec<String> = export
            .screens
            .iter()
            .map(|s| format!("{} ({})", s.name, s.route))
            .collect();
        md.push_str(&format!("- Screens: {}\n", names.join(", ")));
    }
    md.push_str("\n## Tree\n");
    write_markdown_tree(&mut md, &export.hierarchy, 0);
    md
}

fn write_markdown_tree(out: &mut String, node: &AgentWireframeNode, depth: usize) {
    if depth > MAX_EXPORT_DEPTH {
        return;
    }
    let indent = "  ".repeat(depth);
    let label = node
        .props
        .get("text")
        .map(|t| format!(" \"{}\"", t))
        .unwrap_or_default();
    out.push_str(&format!(
        "{}- `{}` ({}){}\n",
        indent, node.id, node.widget_type, label
    ));
    for child in &node.children {
        write_markdown_tree(out, child, depth + 1);
    }
    for (bid, bchildren) in &node.branches {
        out.push_str(&format!("{}  - [branch: {}]\n", indent, bid));
        for child in bchildren {
            write_markdown_tree(out, child, depth + 2);
        }
    }
}

pub fn generate_wireframe_svg(doc: &RuxDocument) -> String {
    let w = doc.window.initial_width.max(320.0);
    let h = doc.window.initial_height.max(240.0);
    let mut elements = String::new();
    let mut y = 24.0;
    render_svg_node(&doc.root, 20.0, &mut y, w - 40.0, &mut elements, 0);
    let final_h = h.max(y + 24.0);
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {} {}\" width=\"{}\" height=\"{}\"><rect width=\"100%\" height=\"100%\" fill=\"#09090b\" rx=\"8\"/><text x=\"20\" y=\"16\" fill=\"#94a3b8\" font-family=\"monospace\" font-size=\"10\">{}</text>{}</svg>",
        w as i64,
        final_h as i64,
        w as i64,
        final_h as i64,
        escape_xml(&doc.metadata.app_name),
        elements
    )
}

fn render_svg_node(
    node: &WidgetNode,
    x: f64,
    y: &mut f64,
    width: f64,
    out: &mut String,
    depth: usize,
) {
    if depth > MAX_EXPORT_DEPTH {
        return;
    }
    let label = node
        .properties
        .text
        .as_ref()
        .map(|t| format!("{}: {}", node.id, t))
        .unwrap_or_else(|| format!("{} ({:?})", node.id, node.widget_type));
    let rect_h = if node.widget_type.is_container() {
        26.0
    } else {
        28.0
    };
    let stroke = if node.widget_type.is_container() {
        "#3b82f6"
    } else {
        "#52525b"
    };
    let fill = if node.widget_type.is_container() {
        "rgba(59,130,246,0.08)"
    } else {
        "#18181b"
    };
    out.push_str(&format!(
        "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"{}\" stroke=\"{}\" rx=\"4\"/><text x=\"{}\" y=\"{}\" fill=\"#e4e4e7\" font-family=\"monospace\" font-size=\"10\">{}</text>",
        x as i64,
        *y as i64,
        width.max(40.0) as i64,
        rect_h as i64,
        fill,
        stroke,
        (x + 8.0) as i64,
        (*y + 17.0) as i64,
        escape_xml(&label)
    ));
    *y += rect_h + 6.0;
    for child in &node.children {
        render_svg_node(child, x + 16.0, y, (width - 16.0).max(40.0), out, depth + 1);
    }
    if !node.branches.is_empty() {
        let active_id = node.active_branch.as_deref();
        let active = active_id
            .and_then(|aid| node.branches.iter().find(|b| b.id == aid))
            .or_else(|| node.branches.first());
        if let Some(branch) = active {
            for child in &branch.children {
                render_svg_node(child, x + 16.0, y, (width - 16.0).max(40.0), out, depth + 1);
            }
        }
    }
}

fn escape_xml(input: &str) -> String {
    input
        .replace('\0', "")
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn find_widget<'a>(node: &'a WidgetNode, id: &str) -> Option<&'a WidgetNode> {
    find_widget_depth(node, id, 0)
}

fn find_widget_depth<'a>(node: &'a WidgetNode, id: &str, depth: usize) -> Option<&'a WidgetNode> {
    if node.id == id {
        return Some(node);
    }
    if depth >= MAX_EXPORT_DEPTH {
        return None;
    }
    for child in &node.children {
        if let Some(found) = find_widget_depth(child, id, depth + 1) {
            return Some(found);
        }
    }
    for branch in &node.branches {
        for child in &branch.children {
            if let Some(found) = find_widget_depth(child, id, depth + 1) {
                return Some(found);
            }
        }
    }
    None
}

fn locate_widget_source(
    source_dir: Option<&Path>,
    rux_path: Option<&str>,
    widget_id: &str,
    framework: TargetFramework,
) -> (Option<String>, Option<usize>) {
    if let Some(dir) = source_dir {
        let candidates = match framework {
            TargetFramework::Slint => {
                vec![dir.join("ui_generated.slint"), dir.join("ui_generated.rs")]
            }
            _ => vec![
                dir.join("src").join("ui_generated.rs"),
                dir.join("ui_generated.rs"),
                dir.join("src").join("controller.rs"),
                dir.join("controller.rs"),
            ],
        };
        for cand in candidates {
            if let Ok(text) = fs::read_to_string(&cand) {
                if let Some((idx, _)) = text
                    .lines()
                    .enumerate()
                    .find(|(_, ln)| ln.contains(widget_id))
                {
                    return (Some(cand.to_string_lossy().to_string()), Some(idx + 1));
                }
            }
        }
    }
    if let Some(rp) = rux_path {
        if let Ok(text) = fs::read_to_string(rp) {
            let needle = format!("\"{}\"", widget_id);
            if let Some((idx, _)) = text
                .lines()
                .enumerate()
                .find(|(_, ln)| ln.contains(&needle))
            {
                return (Some(rp.to_string()), Some(idx + 1));
            }
        }
    }
    (rux_path.map(|s| s.to_string()), None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rux_ast::widget::{PropertyValue, WidgetProperties, WidgetType};

    #[test]
    fn agent_wireframe_export_is_deterministic() {
        let mut doc = RuxDocument::default();
        doc.metadata.app_name = "AgentTestApp".to_string();
        doc.root = WidgetNode {
            id: "root".to_string(),
            widget_type: WidgetType::VBox,
            children: vec![WidgetNode {
                id: "hero_btn".to_string(),
                widget_type: WidgetType::Button,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Launch".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            }],
            ..Default::default()
        };
        doc.annotations.push(CanvasAnnotation {
            id: "pin_1".to_string(),
            widget_id: "hero_btn".to_string(),
            note: "Increase padding to spacing.lg".to_string(),
            category: Some("padding".to_string()),
            resolved: false,
            created_at: None,
        });

        let first = export_agent_wireframe(&doc, TargetFramework::Iced);
        let second = export_agent_wireframe(&doc, TargetFramework::Iced);
        assert_eq!(first.json, second.json);
        assert!(first.json.contains("ruxel.agent_wireframe.v1"));
        assert!(first.svg_snapshot.starts_with("<svg"));
        assert!(first.token_count_estimate > 0);
    }

    #[test]
    fn feedback_prompt_bundles_pins_with_line_numbers() {
        let temp_dir =
            std::env::temp_dir().join(format!("ruxel_pin_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).expect("mkdir");
        let ui_file = temp_dir.join("ui_generated.rs");
        fs::write(
            &ui_file,
            "line1\nline2\nconst ID: &str = \"cta_btn\";\nline4\n",
        )
        .expect("write");

        let mut doc = RuxDocument::default();
        doc.root = WidgetNode {
            id: "root".to_string(),
            widget_type: WidgetType::VBox,
            children: vec![WidgetNode {
                id: "cta_btn".to_string(),
                widget_type: WidgetType::Button,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Buy".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            }],
            ..Default::default()
        };
        doc.annotations.push(CanvasAnnotation {
            id: "p1".to_string(),
            widget_id: "cta_btn".to_string(),
            note: "Unify padding token".to_string(),
            category: Some("padding".to_string()),
            resolved: false,
            created_at: None,
        });

        let res = build_agent_feedback_prompt(&doc, Some(&temp_dir), None, TargetFramework::Iced);
        assert_eq!(res.pin_count, 1);
        assert_eq!(res.pins[0].line, Some(3));
        assert!(res.prompt.contains("Unify padding token"));
        assert!(res.prompt.contains("cta_btn"));
        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn svg_snapshot_escapes_hostile_xml_and_guards_depth() {
        let mut doc = RuxDocument::default();
        doc.metadata.app_name = "<script>alert('xss')</script>".to_string();
        let mut current = WidgetNode {
            id: "leaf".to_string(),
            widget_type: WidgetType::Label,
            properties: WidgetProperties {
                text: Some(PropertyValue::Static("a&b \"c\" 'd' <tag>\0".to_string())),
                ..Default::default()
            },
            ..Default::default()
        };
        for i in 0..95 {
            current = WidgetNode {
                id: format!("n_{}", i),
                widget_type: WidgetType::VBox,
                children: vec![current],
                ..Default::default()
            };
        }
        doc.root = current;

        let bundle = export_agent_wireframe(&doc, TargetFramework::Iced);
        assert!(!bundle.svg_snapshot.contains("<script>"));
        assert!(bundle.svg_snapshot.contains("&lt;script&gt;"));
        assert!(bundle.svg_snapshot.contains("&#39;xss&#39;"));
        assert!(!bundle.svg_snapshot.contains('\0'));
        assert!(!bundle.svg_snapshot.contains("&amp;lt;"));
        assert!(!bundle.svg_snapshot.contains("&amp;amp;"));

        let mut clean_doc = RuxDocument::default();
        clean_doc.metadata.app_name = "Save & Continue".to_string();
        let clean_bundle = export_agent_wireframe(&clean_doc, TargetFramework::Iced);
        assert!(clean_bundle.svg_snapshot.contains("Save &amp; Continue"));
        assert!(!clean_bundle.svg_snapshot.contains("&amp;amp;"));
    }
}
