use rux_ast::document::{RuxDocument, ScreenDefinition};
use rux_ast::validator::DocumentValidator;
use rux_ast::widget::{WidgetBindings, WidgetEvents, WidgetNode, WidgetProperties, WidgetType};
use rux_codegen::{RouterGenerator, TargetFramework};

fn make_screen_root(id: &str) -> WidgetNode {
    WidgetNode {
        id: id.to_string(),
        widget_type: WidgetType::VBox,
        slot: None,
        properties: WidgetProperties::default(),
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
fn router_generator_emits_variants_for_all_frameworks_from_document_screens() {
    let mut doc = RuxDocument::default();
    doc.screens = vec![
        ScreenDefinition {
            id: "home".to_string(),
            name: "Home".to_string(),
            route: "/".to_string(),
            root: make_screen_root("home_root"),
            transition: None,
        },
        ScreenDefinition {
            id: "settings_view".to_string(),
            name: "Settings".to_string(),
            route: "/settings".to_string(),
            root: make_screen_root("settings_root"),
            transition: Some("push".to_string()),
        },
    ];
    doc.active_screen = Some("home".to_string());

    let iced_router = RouterGenerator::generate_router_from_document(&doc, TargetFramework::Iced);
    assert!(iced_router.content.contains("AppScreen::Home"));
    assert!(iced_router.content.contains("AppScreen::SettingsView"));

    let egui_router = RouterGenerator::generate_router_from_document(&doc, TargetFramework::Egui);
    assert!(egui_router.content.contains("AppScreen::SettingsView"));

    let dioxus_router =
        RouterGenerator::generate_router_from_document(&doc, TargetFramework::Dioxus);
    assert!(dioxus_router.content.contains("#[route(\"/settings\")]"));
    assert!(dioxus_router.content.contains("SettingsView {}"));

    let slint_router = RouterGenerator::generate_router_from_document(&doc, TargetFramework::Slint);
    assert!(slint_router.content.contains("is-settings-view-active"));

    let validator = DocumentValidator::new();
    assert!(validator.validate_document(&doc).is_ok());
}
