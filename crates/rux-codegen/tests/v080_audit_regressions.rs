use std::collections::BTreeMap;

use rux_ast::document::{ComponentDefinition, RuxDocument};
use rux_ast::widget::{
    ConditionalBranch, EventHandler, PropertyValue, WidgetBindings, WidgetEvents, WidgetNode,
    WidgetProperties, WidgetType,
};
use rux_codegen::events::EventCollector;
use rux_codegen::plugins::dioxus::DioxusPlugin;
use rux_codegen::plugins::slint::{SlintParser, SlintPlugin};
use rux_codegen::state::StateInferenceEngine;
use rux_codegen::view::generate_widget_ids_tokens;
use rux_codegen::{AstPatcher, CodegenOptions, PluginRegistry, TargetFramework};

fn leaf(id: &str, widget_type: WidgetType, props: WidgetProperties) -> WidgetNode {
    WidgetNode {
        id: id.to_string(),
        widget_type,
        slot: None,
        properties: props,
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children: Vec::new(),
        branches: Vec::new(),
        active_branch: None,
    }
}

#[test]
fn utf8_crlf_and_escaped_quotes_patch_cleanly_in_rust() {
    let source = "pub fn view() {\r\n    let greeting = \"🚀 Hello\";\r\n    let label = text(\"Old\");\r\n}\r\n";
    let patched = AstPatcher::patch_property_with_hint(
        source,
        "label_1",
        "text",
        &PropertyValue::Static("Say \"Hi\" 🚀".to_string()),
        Some("Old"),
    )
    .expect("utf8 crlf patch succeeds");
    assert!(patched.contains("\"Say \\\"Hi\\\" 🚀\""));
    assert!(patched.contains("\"🚀 Hello\""));
}

#[test]
fn slint_parser_skips_prefabs_and_globals_and_imports_tab_widget() {
    let mut doc = RuxDocument::default();
    let mut components = BTreeMap::new();
    components.insert(
        "MetricCard".to_string(),
        ComponentDefinition {
            name: "MetricCard".to_string(),
            root: leaf(
                "card_lbl",
                WidgetType::Label,
                WidgetProperties {
                    text: Some(PropertyValue::Static("KPI".to_string())),
                    ..Default::default()
                },
            ),
            file_path: None,
            description: None,
            props: Vec::new(),
        },
    );
    components.insert(
        "metric card".to_string(),
        ComponentDefinition {
            name: "metric card".to_string(),
            root: leaf(
                "card_lbl_dup",
                WidgetType::Label,
                WidgetProperties {
                    text: Some(PropertyValue::Static("DUP".to_string())),
                    ..Default::default()
                },
            ),
            file_path: None,
            description: None,
            props: Vec::new(),
        },
    );
    doc.components = components;
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::TabPane,
        slot: None,
        properties: WidgetProperties {
            tabs: vec!["One".to_string(), "Two".to_string()],
            ..Default::default()
        },
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children: vec![leaf(
            "main_label",
            WidgetType::Label,
            WidgetProperties {
                text: Some(PropertyValue::Static("Main \"Title\"".to_string())),
                ..Default::default()
            },
        )],
        branches: Vec::new(),
        active_branch: None,
    };

    let registry = PluginRegistry::new();
    let options = CodegenOptions::default();

    let slint_out = registry
        .generate(TargetFramework::Slint, &doc, None, &options)
        .expect("slint codegen");
    let slint_file = slint_out
        .auxiliary_files
        .iter()
        .find(|f| f.filename == "ui_generated.slint")
        .expect("slint file");
    assert!(slint_file.content.contains("TabWidget"));
    assert_eq!(
        slint_file.content.matches("component MetricCard {").count(),
        1
    );

    let slint_with_global = format!(
        "export global Theme {{ in property <color> bg: #000000; }}\n\n{}",
        slint_file.content
    );
    let parsed = SlintParser::new(&slint_with_global)
        .parse()
        .expect("slint parse");
    assert_eq!(parsed.tag, "MainWindow");

    let patched_slint = SlintPlugin::patch_slint_property(
        &slint_with_global,
        "text",
        &PropertyValue::Static("Updated \"Title\"".to_string()),
        Some("Main \\\"Title\\\""),
    )
    .or_else(|_| {
        SlintPlugin::patch_slint_property(
            &slint_with_global,
            "text",
            &PropertyValue::Static("Updated \"Title\"".to_string()),
            None,
        )
    })
    .expect("slint property patch");
    assert!(patched_slint.contains("\"Updated \\\"Title\\\"\""));

    let iced_out = registry
        .generate(TargetFramework::Iced, &doc, None, &options)
        .expect("iced codegen");
    assert!(iced_out.ui_generated_code.contains("tooltip"));
    let card_mod = iced_out
        .auxiliary_files
        .iter()
        .find(|f| f.filename.ends_with("metric_card.rs"))
        .expect("iced prefab module");
    assert!(card_mod
        .content
        .contains("pub fn view<'a, M: 'a>() -> Element<'a, M>"));
    assert_eq!(
        iced_out
            .auxiliary_files
            .iter()
            .filter(|f| f.content.contains("pub struct MetricCard"))
            .count(),
        1
    );

    let egui_out = registry
        .generate(TargetFramework::Egui, &doc, None, &options)
        .expect("egui codegen");
    assert_eq!(
        egui_out
            .auxiliary_files
            .iter()
            .filter(|f| f.content.contains("pub struct MetricCard"))
            .count(),
        1
    );
}

#[test]
fn dioxus_targets_app_ui_instead_of_prefab_component() {
    let source = r#"
use dioxus::prelude::*;
#[component]
pub fn MetricCard() -> Element {
    rsx! {
        div {
            "PrefabLabel"
        }
    }
}
#[component]
pub fn AppUi() -> Element {
    rsx! {
        div {
            button {
                "OldAction"
            }
        }
    }
}
"#;
    let parsed = DioxusPlugin::reverse_parse_rsx(source).expect("reverse parse AppUi");
    assert!(parsed
        .children
        .iter()
        .any(|c| c.widget_type == WidgetType::Button));

    let patched = DioxusPlugin::patch_dioxus_property(
        source,
        "text",
        &PropertyValue::Static("New \"Action\"".to_string()),
        Some("OldAction"),
    )
    .expect("patch AppUi text");
    assert!(patched.contains("\"PrefabLabel\""));
    assert!(patched.contains("\"New \\\"Action\\\"\""));
}

#[test]
fn events_state_and_widget_ids_recurse_into_conditional_branches() {
    let mut branch_btn = leaf(
        "branch_submit_btn",
        WidgetType::Button,
        WidgetProperties {
            text: Some(PropertyValue::Static("Retry".to_string())),
            ..Default::default()
        },
    );
    branch_btn.events.on_click = Some(EventHandler {
        handler_name: "retry_fetch".to_string(),
        message: None,
        navigate_to: None,
    });

    let mut branch_input = leaf(
        "branch_query_input",
        WidgetType::TextInput,
        WidgetProperties::default(),
    );
    branch_input.bindings.value = Some("retry_query".to_string());

    let mut doc = RuxDocument::default();
    doc.root = WidgetNode {
        id: "cond_root".to_string(),
        widget_type: WidgetType::ConditionalNode,
        slot: None,
        properties: WidgetProperties {
            condition: Some("state.load_state".to_string()),
            ..Default::default()
        },
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children: Vec::new(),
        active_branch: Some("error".to_string()),
        branches: vec![ConditionalBranch {
            id: "error".to_string(),
            label: "Error".to_string(),
            condition_expr: Some("LoadState::Error".to_string()),
            children: vec![branch_btn, branch_input],
        }],
    };

    let events = EventCollector::collect_document(&doc);
    assert!(events.iter().any(|e| e.handler_name == "on_retry_fetch"));

    let fields = StateInferenceEngine::infer_document(&doc);
    assert!(fields.iter().any(|f| f.name == "retry_query"));

    let ids_tokens = generate_widget_ids_tokens(&doc).to_string();
    assert!(ids_tokens.contains("branch_submit_btn"));
    assert!(ids_tokens.contains("branch_query_input"));
}
