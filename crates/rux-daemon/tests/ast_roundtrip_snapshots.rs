use rux_ast::document::RuxDocument;
use rux_ast::ui_model::UiModel;
use rux_ast::widget::{ConditionalBranch, PropertyValue, WidgetNode, WidgetProperties, WidgetType};
use rux_codegen::{AstPatcher, CodegenOptions, PluginRegistry, ReverseParser, TargetFramework};

#[test]
fn iced_complex_layout_and_comments_roundtrip() {
    let source = r#"pub fn view<'a>(state: &'a AppState) -> iced::Element<'a, UiMessage> {
    // Primary container comment
    column![
        text("Dashboard Header"),
        // Action button comment
        button(text("Submit")).on_press(UiMessage::OnSubmit),
    ]
    .spacing(12.0)
    .into()
}
"#;
    let mut doc = RuxDocument::default();
    ReverseParser::patch_document(&mut doc, source, Some(TargetFramework::Iced))
        .expect("reverse parse iced");
    let patched = AstPatcher::patch_property_with_hint(
        source,
        "submit_btn",
        "text",
        &PropertyValue::Static("Confirm Order".to_string()),
        Some("Submit"),
    )
    .expect("patch iced button");
    insta::assert_snapshot!("iced_complex_layout_and_comments_roundtrip", patched);
}

#[test]
fn iced_conditional_branches_preserved_roundtrip() {
    let source = r#"pub fn view<'a>(state: &'a AppState) -> iced::Element<'a, UiMessage> {
    column![
        container(
            match state.status {
                Status::Loading => column![text("Loading data...")],
                Status::Error => column![text("Failed to load")],
                Status::Success => column![text("All systems nominal")],
            }
        ),
    ]
    .into()
}
"#;
    let patched = AstPatcher::patch_property_with_hint(
        source,
        "loading_lbl",
        "text",
        &PropertyValue::Static("Fetching latest metrics...".to_string()),
        Some("Loading data..."),
    )
    .expect("patch iced match arm");
    insta::assert_snapshot!("iced_conditional_branches_preserved_roundtrip", patched);
}

#[test]
fn egui_complex_layout_and_custom_logic_roundtrip() {
    let source = r#"pub fn render_ui<H: UiHandler>(ui: &mut egui::Ui, state: &mut AppState, handler: &mut H) {
    // Custom analytics hook
    let is_ready = true;
    ui.vertical(|ui| {
        ui.label("Settings Panel");
        if ui.button("Apply").clicked() {
            handler.dispatch(state, UiMessage::Apply);
        }
        if is_ready {
            ui.label("Ready State");
        }
    });
}
"#;
    let mut doc = RuxDocument::default();
    ReverseParser::patch_document(&mut doc, source, Some(TargetFramework::Egui))
        .expect("reverse parse egui");
    let patched = AstPatcher::patch_property_with_hint(
        source,
        "apply_btn",
        "text",
        &PropertyValue::Static("Save Settings".to_string()),
        Some("Apply"),
    )
    .expect("patch egui button");
    insta::assert_snapshot!("egui_complex_layout_and_custom_logic_roundtrip", patched);
}

#[test]
fn egui_conditional_branch_roundtrip() {
    let source = r#"pub fn render_ui<H: UiHandler>(ui: &mut egui::Ui, state: &mut AppState, handler: &mut H) {
    match state.mode {
        Mode::Idle => {
            ui.label("Idle");
        }
        Mode::Running => {
            ui.label("Running job");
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
        .expect("conditional node");
    insta::assert_yaml_snapshot!("egui_conditional_branch_roundtrip", cond.branches);
}

#[test]
fn dioxus_rsx_comments_signals_control_flow_roundtrip() {
    let source = r#"use dioxus::prelude::*;

pub fn AppUi() -> Element {
    let mut count = use_signal(|| 0);
    // Preserve surrounding Rust logic
    rsx! {
        div {
            style: "display: flex; flex-direction: column;",
            // Title node
            span { "Old Banner" }
            if *count.read() > 5 {
                p { "Threshold exceeded" }
            }
            button {
                onclick: move |_| count += 1,
                "Bump"
            }
        }
    }
}
"#;
    let mut doc = RuxDocument::default();
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::VBox,
        children: vec![
            WidgetNode {
                id: "banner".to_string(),
                widget_type: WidgetType::Label,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("New Banner".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
            WidgetNode {
                id: "bump_btn".to_string(),
                widget_type: WidgetType::Button,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Increment Counter".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let patched =
        AstPatcher::patch_ui_source(source, &doc, TargetFramework::Dioxus).expect("patch dioxus");
    insta::assert_snapshot!(
        "dioxus_rsx_comments_signals_control_flow_roundtrip",
        patched
    );
}

#[test]
fn slint_custom_callbacks_comments_targeted_patch_roundtrip() {
    let source = r#"import { Button, VerticalBox } from "std-widgets.slint";

// Preserve license header comment
export component MainWindow inherits Window {
    in-out property <int> retries: 0;
    callback on_retry();

    VerticalBox {
        spacing: 8px;
        // Preserve heading comment
        Text {
            text: "Status: Waiting";
            color: #94a3b8;
        }
        Button {
            text: "Retry";
            clicked => {
                root.retries += 1;
                root.on_retry();
            }
        }
    }
}
"#;
    let mut doc = RuxDocument::default();
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::VBox,
        children: vec![
            WidgetNode {
                id: "status_txt".to_string(),
                widget_type: WidgetType::Label,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Status: Connected".to_string())),
                    text_color: Some("#10b981".to_string()),
                    ..Default::default()
                },
                ..Default::default()
            },
            WidgetNode {
                id: "retry_btn".to_string(),
                widget_type: WidgetType::Button,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Refresh Now".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let patched =
        AstPatcher::patch_ui_source(source, &doc, TargetFramework::Slint).expect("patch slint");
    insta::assert_snapshot!(
        "slint_custom_callbacks_comments_targeted_patch_roundtrip",
        patched
    );
}

#[test]
fn multi_framework_ui_model_parity_snapshot() {
    let mut doc = RuxDocument::default();
    doc.metadata.app_name = "ParityShowcase".to_string();
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::VBox,
        children: vec![
            WidgetNode {
                id: "heading".to_string(),
                widget_type: WidgetType::Label,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Ruxel Parity".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
            WidgetNode {
                id: "state_gate".to_string(),
                widget_type: WidgetType::ConditionalNode,
                properties: WidgetProperties {
                    condition: Some("match state.phase".to_string()),
                    ..Default::default()
                },
                active_branch: Some("ready".to_string()),
                branches: vec![
                    ConditionalBranch {
                        id: "loading".to_string(),
                        label: "Loading".to_string(),
                        condition_expr: Some("Phase::Loading".to_string()),
                        children: Vec::new(),
                    },
                    ConditionalBranch {
                        id: "ready".to_string(),
                        label: "Ready".to_string(),
                        condition_expr: Some("Phase::Ready".to_string()),
                        children: Vec::new(),
                    },
                ],
                ..Default::default()
            },
        ],
        ..Default::default()
    };

    let model = UiModel::from_document(&doc);
    let registry = PluginRegistry::new();
    let opts = CodegenOptions::default();

    let summary = serde_json::json!({
        "app_name": model.app_name,
        "node_count": model.node_count(),
        "iced_has_match": registry.generate_from_model(TargetFramework::Iced, &model, &doc, None, &opts).unwrap().ui_generated_code.contains("Phase::Ready"),
        "egui_has_match": registry.generate_from_model(TargetFramework::Egui, &model, &doc, None, &opts).unwrap().ui_generated_code.contains("Phase::Ready"),
        "dioxus_has_match": registry.generate_from_model(TargetFramework::Dioxus, &model, &doc, None, &opts).unwrap().ui_generated_code.contains("Phase::Ready"),
        "slint_has_component": registry.generate_from_model(TargetFramework::Slint, &model, &doc, None, &opts).unwrap().auxiliary_files[0].content.contains("MainWindow"),
    });
    insta::assert_yaml_snapshot!("multi_framework_ui_model_parity_snapshot", summary);
}
