use std::collections::BTreeMap;

use rux_ast::document::{ComponentDefinition, RuxDocument};
use rux_ast::widget::{WidgetBindings, WidgetEvents, WidgetNode, WidgetProperties, WidgetType};
use rux_codegen::{CodegenOptions, PluginRegistry, TargetFramework};

fn build_prefab_document() -> RuxDocument {
    let mut doc = RuxDocument::default();
    let card_root = WidgetNode {
        id: "card_root".to_string(),
        widget_type: WidgetType::VBox,
        slot: None,
        properties: WidgetProperties::default(),
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children: vec![WidgetNode {
            id: "card_title".to_string(),
            widget_type: WidgetType::Label,
            slot: None,
            properties: WidgetProperties {
                text: Some(rux_ast::widget::PropertyValue::Static(
                    "Metric Value".to_string(),
                )),
                ..Default::default()
            },
            layout: None,
            events: WidgetEvents::default(),
            bindings: WidgetBindings::default(),
            animations: Vec::new(),
            children: Vec::new(),
            branches: Vec::new(),
            active_branch: None,
        }],
        branches: Vec::new(),
        active_branch: None,
    };

    let mut components = BTreeMap::new();
    components.insert(
        "metric card".to_string(),
        ComponentDefinition {
            name: "metric card".to_string(),
            root: card_root,
            file_path: None,
            description: Some("Reusable metric tile".to_string()),
            props: Vec::new(),
        },
    );
    doc.components = components;
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::VBox,
        slot: None,
        properties: WidgetProperties::default(),
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children: vec![WidgetNode {
            id: "card_instance_1".to_string(),
            widget_type: WidgetType::CustomComponent,
            slot: None,
            properties: WidgetProperties {
                custom_type: Some("metric card".to_string()),
                ..Default::default()
            },
            layout: None,
            events: WidgetEvents::default(),
            bindings: WidgetBindings::default(),
            animations: Vec::new(),
            children: Vec::new(),
            branches: Vec::new(),
            active_branch: None,
        }],
        branches: Vec::new(),
        active_branch: None,
    };
    doc
}

#[test]
fn prefabs_emit_reusable_helpers_and_call_sites_across_all_four_backends() {
    let doc = build_prefab_document();
    let registry = PluginRegistry::new();
    let options = CodegenOptions::default();

    let iced = registry
        .generate(TargetFramework::Iced, &doc, None, &options)
        .unwrap();
    assert!(syn::parse_file(&iced.ui_generated_code).is_ok());
    assert!(iced.ui_generated_code.contains("MetricCard::view()"));
    assert!(iced
        .auxiliary_files
        .iter()
        .any(|f| f.content.contains("pub struct MetricCard")));

    let egui = registry
        .generate(TargetFramework::Egui, &doc, None, &options)
        .unwrap();
    assert!(syn::parse_file(&egui.ui_generated_code).is_ok());
    assert!(egui.ui_generated_code.contains("MetricCard::show(ui)"));
    assert!(egui
        .auxiliary_files
        .iter()
        .any(|f| f.content.contains("pub struct MetricCard")));

    let dioxus = registry
        .generate(TargetFramework::Dioxus, &doc, None, &options)
        .unwrap();
    assert!(syn::parse_file(&dioxus.ui_generated_code).is_ok());
    assert!(dioxus
        .ui_generated_code
        .contains("pub fn MetricCard() -> Element"));
    assert!(dioxus.ui_generated_code.contains("MetricCard {}"));

    let slint = registry
        .generate(TargetFramework::Slint, &doc, None, &options)
        .unwrap();
    let slint_file = slint
        .auxiliary_files
        .iter()
        .find(|f| f.filename == "ui_generated.slint")
        .unwrap();
    assert!(slint_file.content.contains("component MetricCard {"));
    assert!(slint_file.content.contains("MetricCard {"));
}
