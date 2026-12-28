use std::fs;
use std::path::PathBuf;

use rux_ast::document::RuxDocument;
use rux_ast::ui_model::UiModel;
use rux_ast::validator::DocumentValidator;
use rux_codegen::{generate_theme_file, CodegenOptions, PluginRegistry, TargetFramework};
use rux_figma::import_figma_design_tokens;

fn fixture_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("examples")
        .join("v080_studio_showcase")
}

#[test]
fn v080_showcase_end_to_end_pipeline() {
    let dir = fixture_dir();
    let app_rux = fs::read_to_string(dir.join("app.rux")).expect("app.rux readable");
    let tokens_json = fs::read_to_string(dir.join("tokens.json")).expect("tokens.json readable");

    let mut doc = RuxDocument::from_json(&app_rux).expect("app.rux parses");
    let validator = DocumentValidator::new();
    let validation = validator.validate_document(&doc);
    assert!(
        validation.is_ok(),
        "validation errors: {:?}",
        validation.err()
    );

    let tokens_result =
        import_figma_design_tokens(&tokens_json, Some(&doc.theme)).expect("tokens import succeeds");
    assert_eq!(tokens_result.theme.color_palettes.light.primary, "#2563EB");
    assert_eq!(tokens_result.theme.color_palettes.dark.surface, "#18181B");
    assert_eq!(tokens_result.theme.spacing.md, 16.0);
    doc.theme = tokens_result.theme;

    let theme_rs = generate_theme_file(&doc, TargetFramework::Iced);
    assert!(syn::parse_file(&theme_rs.content).is_ok());

    let model = UiModel::from_document(&doc);
    assert_eq!(model.app_name, "StudioShowcase");

    let registry = PluginRegistry::new();
    let options = CodegenOptions::default();

    let iced = registry
        .generate(TargetFramework::Iced, &doc, None, &options)
        .expect("iced codegen");
    assert!(syn::parse_file(&iced.ui_generated_code).is_ok());
    assert!(iced.ui_generated_code.contains("MetricCard::view()"));
    assert!(iced.ui_generated_code.contains("scrollable("));
    assert!(iced.ui_generated_code.contains("tooltip("));
    assert!(iced.ui_generated_code.contains("Loading..."));
    assert!(iced.ui_generated_code.contains("Failed to load"));
    assert!(iced
        .auxiliary_files
        .iter()
        .any(|f| f.filename == "router.rs" && f.content.contains("AppScreen::Settings")));

    let egui = registry
        .generate(TargetFramework::Egui, &doc, None, &options)
        .expect("egui codegen");
    assert!(syn::parse_file(&egui.ui_generated_code).is_ok());
    assert!(egui.ui_generated_code.contains("MetricCard::show(ui)"));
    assert!(egui.ui_generated_code.contains("ScrollArea::vertical()"));
    assert!(egui.ui_generated_code.contains("selectable_value"));
    assert!(egui.ui_generated_code.contains("egui::Grid::new"));
    assert!(egui.ui_generated_code.contains("on_hover_text"));

    let dioxus = registry
        .generate(TargetFramework::Dioxus, &doc, None, &options)
        .expect("dioxus codegen");
    assert!(syn::parse_file(&dioxus.ui_generated_code).is_ok());
    assert!(dioxus
        .ui_generated_code
        .contains("pub fn MetricCard() -> Element"));
    assert!(dioxus.ui_generated_code.contains("MetricCard {}"));

    let slint = registry
        .generate(TargetFramework::Slint, &doc, None, &options)
        .expect("slint codegen");
    let slint_file = slint
        .auxiliary_files
        .iter()
        .find(|f| f.filename == "ui_generated.slint")
        .expect("ui_generated.slint emitted");
    assert!(slint_file.content.contains("component MetricCard {"));
    assert!(slint_file.content.contains("TabWidget"));
    assert!(slint_file.content.contains("GridLayout"));
}
