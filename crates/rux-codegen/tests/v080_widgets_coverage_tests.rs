use rux_ast::document::RuxDocument;
use rux_ast::widget::{
    PropertyValue, WidgetBindings, WidgetEvents, WidgetNode, WidgetProperties, WidgetType,
};
use rux_codegen::{CodegenOptions, PluginRegistry, TargetFramework};

fn leaf_label(id: &str, text: &str) -> WidgetNode {
    WidgetNode {
        id: id.to_string(),
        widget_type: WidgetType::Label,
        slot: None,
        properties: WidgetProperties {
            text: Some(PropertyValue::Static(text.to_string())),
            ..Default::default()
        },
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children: Vec::new(),
        branches: Vec::new(),
        active_branch: None,
    }
}

fn container(
    id: &str,
    widget_type: WidgetType,
    properties: WidgetProperties,
    children: Vec<WidgetNode>,
) -> WidgetNode {
    WidgetNode {
        id: id.to_string(),
        widget_type,
        slot: None,
        properties,
        layout: None,
        events: WidgetEvents::default(),
        bindings: WidgetBindings::default(),
        animations: Vec::new(),
        children,
        branches: Vec::new(),
        active_branch: None,
    }
}

#[test]
fn scrollable_grid_tabs_and_tooltip_generate_clean_code_across_backends() {
    let mut doc = RuxDocument::default();
    doc.root = container(
        "root",
        WidgetType::ScrollPane,
        WidgetProperties {
            scroll_direction: Some("both".to_string()),
            ..Default::default()
        },
        vec![
            container(
                "tabs_main",
                WidgetType::TabPane,
                WidgetProperties {
                    tabs: vec!["Overview".to_string(), "Metrics".to_string()],
                    active_tab: Some(0),
                    ..Default::default()
                },
                vec![leaf_label("tab_body_0", "Overview Content")],
            ),
            container(
                "stats_grid",
                WidgetType::Grid,
                WidgetProperties {
                    grid_columns: Some(2),
                    ..Default::default()
                },
                vec![leaf_label("cell_a", "A"), leaf_label("cell_b", "B")],
            ),
            container(
                "tip_box",
                WidgetType::Tooltip,
                WidgetProperties {
                    tooltip_text: Some("Shows total count".to_string()),
                    tooltip_position: Some("bottom".to_string()),
                    ..Default::default()
                },
                vec![leaf_label("tip_trigger", "Hover me")],
            ),
        ],
    );

    let registry = PluginRegistry::new();
    let options = CodegenOptions::default();

    let iced = registry
        .generate(TargetFramework::Iced, &doc, None, &options)
        .unwrap();
    assert!(syn::parse_file(&iced.ui_generated_code).is_ok());
    assert!(iced.ui_generated_code.contains("scrollable("));
    assert!(iced.ui_generated_code.contains("Direction::Both"));
    assert!(iced.ui_generated_code.contains("tooltip("));
    assert!(iced.ui_generated_code.contains("Position::Bottom"));
    assert!(iced.ui_generated_code.contains("Overview"));

    let egui = registry
        .generate(TargetFramework::Egui, &doc, None, &options)
        .unwrap();
    assert!(syn::parse_file(&egui.ui_generated_code).is_ok());
    assert!(egui.ui_generated_code.contains("ScrollArea::both()"));
    assert!(egui.ui_generated_code.contains("selectable_value"));
    assert!(egui.ui_generated_code.contains("egui::Grid::new"));
    assert!(egui.ui_generated_code.contains("on_hover_text"));

    let dioxus = registry
        .generate(TargetFramework::Dioxus, &doc, None, &options)
        .unwrap();
    assert!(syn::parse_file(&dioxus.ui_generated_code).is_ok());
    assert!(dioxus.ui_generated_code.contains("grid-template-columns"));
    assert!(
        dioxus.ui_generated_code.contains("title")
            && dioxus.ui_generated_code.contains("Shows total count")
    );

    let slint = registry
        .generate(TargetFramework::Slint, &doc, None, &options)
        .unwrap();
    let slint_file = slint
        .auxiliary_files
        .iter()
        .find(|f| f.filename == "ui_generated.slint")
        .unwrap();
    assert!(slint_file.content.contains("TabWidget"));
    assert!(slint_file.content.contains("GridLayout"));
    assert!(slint_file.content.contains("accessible-description"));
}
