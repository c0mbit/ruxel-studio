use rux_ast::document::RuxDocument;
use rux_ast::widget::{ConditionalBranch, PropertyValue, WidgetNode, WidgetProperties, WidgetType};
use rux_codegen::{AstPatcher, CodegenOptions, PluginRegistry, ReverseParser, TargetFramework};

#[test]
fn multi_branch_conditional_node_codegen_and_patch_preserves_other_branches() {
    let mut doc = RuxDocument::default();
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::VBox,
        children: vec![WidgetNode {
            id: "state_switch".to_string(),
            widget_type: WidgetType::ConditionalNode,
            properties: WidgetProperties {
                condition: Some("match state.status".to_string()),
                ..Default::default()
            },
            active_branch: Some("loading".to_string()),
            branches: vec![
                ConditionalBranch {
                    id: "loading".to_string(),
                    label: "Loading".to_string(),
                    condition_expr: Some("Status::Loading".to_string()),
                    children: vec![WidgetNode {
                        id: "loading_lbl".to_string(),
                        widget_type: WidgetType::Label,
                        properties: WidgetProperties {
                            text: Some(PropertyValue::Static("Loading data...".to_string())),
                            ..Default::default()
                        },
                        ..Default::default()
                    }],
                },
                ConditionalBranch {
                    id: "error".to_string(),
                    label: "Error".to_string(),
                    condition_expr: Some("Status::Error".to_string()),
                    children: vec![WidgetNode {
                        id: "error_lbl".to_string(),
                        widget_type: WidgetType::Label,
                        properties: WidgetProperties {
                            text: Some(PropertyValue::Static("Failed to load".to_string())),
                            ..Default::default()
                        },
                        ..Default::default()
                    }],
                },
                ConditionalBranch {
                    id: "success".to_string(),
                    label: "Success".to_string(),
                    condition_expr: Some("Status::Success".to_string()),
                    children: vec![WidgetNode {
                        id: "success_lbl".to_string(),
                        widget_type: WidgetType::Label,
                        properties: WidgetProperties {
                            text: Some(PropertyValue::Static("All set".to_string())),
                            ..Default::default()
                        },
                        ..Default::default()
                    }],
                },
            ],
            ..Default::default()
        }],
        ..Default::default()
    };

    let registry = PluginRegistry::new();
    let opts = CodegenOptions::default();

    let iced_out = registry
        .generate(TargetFramework::Iced, &doc, None, &opts)
        .expect("iced codegen");
    assert!(iced_out.ui_generated_code.contains("Status::Loading"));
    assert!(iced_out.ui_generated_code.contains("Status::Error"));
    assert!(iced_out.ui_generated_code.contains("Status::Success"));

    let patched_iced = AstPatcher::patch_property_with_hint(
        &iced_out.ui_generated_code,
        "loading_lbl",
        "text",
        &PropertyValue::Static("Fetching...".to_string()),
        Some("Loading data..."),
    )
    .expect("patch active branch");
    assert!(patched_iced.contains("Fetching..."));
    assert!(patched_iced.contains("Failed to load"));
    assert!(patched_iced.contains("All set"));

    let egui_out = registry
        .generate(TargetFramework::Egui, &doc, None, &opts)
        .expect("egui codegen");
    assert!(egui_out.ui_generated_code.contains("match state.status"));
    assert!(egui_out.ui_generated_code.contains("Status::Error"));

    let dioxus_out = registry
        .generate(TargetFramework::Dioxus, &doc, None, &opts)
        .expect("dioxus codegen");
    assert!(dioxus_out.ui_generated_code.contains("Status::Loading"));
    assert!(dioxus_out.ui_generated_code.contains("Status::Success"));
}

#[test]
fn reverse_parser_extracts_egui_match_arms_as_branches() {
    let source = r#"
pub fn render_ui<H: UiHandler>(ui: &mut egui::Ui, state: &mut AppState, handler: &mut H) {
    match state.view_state {
        ViewState::Loading => {
            ui.label("Loading...");
        }
        ViewState::Error => {
            ui.label("Oops");
        }
        ViewState::Ready => {
            ui.label("Ready!");
        }
    }
}
"#;
    let mut doc = RuxDocument::default();
    ReverseParser::patch_document(&mut doc, source, Some(TargetFramework::Egui))
        .expect("reverse parse egui match");
    let cond = doc
        .root
        .children
        .iter()
        .find(|n| n.widget_type == WidgetType::ConditionalNode)
        .expect("conditional node extracted");
    assert_eq!(cond.branches.len(), 3);
    assert_eq!(cond.branches[0].label, "Loading");
    assert_eq!(cond.branches[1].label, "Error");
    assert_eq!(cond.branches[2].label, "Ready");
}
