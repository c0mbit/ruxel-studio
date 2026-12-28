use rux_ast::document::RuxDocument;
use rux_ast::widget::{PropertyValue, WidgetNode, WidgetProperties, WidgetType};
use rux_codegen::{AstPatcher, CodegenOptions, PluginRegistry, TargetFramework};

#[test]
fn dioxus_localized_patch_preserves_comments_signals_and_control_flow() {
    let existing = r#"use dioxus::prelude::*;

pub fn AppUi() -> Element {
    let mut counter = use_signal(|| 0);
    // Keep this custom signal comment untouched
    rsx! {
        div {
            style: "display: flex; flex-direction: column;",
            // Header comment inside RSX
            span { "Old Title" }
            if *counter.read() > 0 {
                p { "Positive count" }
            }
            button {
                onclick: move |_| counter += 1,
                "Increment"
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
                id: "title_lbl".to_string(),
                widget_type: WidgetType::Label,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Updated Title".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
            WidgetNode {
                id: "inc_btn".to_string(),
                widget_type: WidgetType::Button,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Add One".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
        ],
        ..Default::default()
    };

    let registry = PluginRegistry::new();
    let opts = CodegenOptions {
        existing_ui_code: Some(existing.to_string()),
        ..Default::default()
    };
    let out = registry
        .generate(TargetFramework::Dioxus, &doc, None, &opts)
        .expect("dioxus lossless patch");

    assert!(out
        .ui_generated_code
        .contains("// Keep this custom signal comment untouched"));
    assert!(out
        .ui_generated_code
        .contains("// Header comment inside RSX"));
    assert!(out
        .ui_generated_code
        .contains("let mut counter = use_signal(|| 0);"));
    assert!(out.ui_generated_code.contains("if *counter.read() > 0"));
    assert!(out
        .ui_generated_code
        .contains("onclick: move |_| counter += 1,"));
    assert!(out.ui_generated_code.contains("\"Updated Title\""));
    assert!(out.ui_generated_code.contains("\"Add One\""));
}

#[test]
fn slint_localized_patch_preserves_comments_callbacks_and_globals() {
    let existing = r#"import { Button, VerticalBox } from "std-widgets.slint";

// Hand-authored header comment
export component MainWindow inherits Window {
    in-out property <int> custom_counter: 0;
    callback on_custom_reset();

    VerticalBox {
        spacing: 12px;
        // Title comment
        Text {
            text: "Old Heading";
            color: #111111;
        }
        Button {
            text: "Save";
            clicked => {
                root.custom_counter += 1;
                root.on_custom_reset();
            }
        }
    }
}

export global CustomBrand {
    out property <color> accent: #ff00aa;
}
"#;

    let mut doc = RuxDocument::default();
    doc.root = WidgetNode {
        id: "root".to_string(),
        widget_type: WidgetType::VBox,
        children: vec![
            WidgetNode {
                id: "heading".to_string(),
                widget_type: WidgetType::Label,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("New Heading".to_string())),
                    text_color: Some("#2563eb".to_string()),
                    ..Default::default()
                },
                ..Default::default()
            },
            WidgetNode {
                id: "save_btn".to_string(),
                widget_type: WidgetType::Button,
                properties: WidgetProperties {
                    text: Some(PropertyValue::Static("Apply Changes".to_string())),
                    ..Default::default()
                },
                ..Default::default()
            },
        ],
        ..Default::default()
    };

    let patched = AstPatcher::patch_ui_source(existing, &doc, TargetFramework::Slint)
        .expect("slint lossless patch");

    assert!(patched.contains("// Hand-authored header comment"));
    assert!(patched.contains("// Title comment"));
    assert!(patched.contains("in-out property <int> custom_counter: 0;"));
    assert!(patched.contains("root.on_custom_reset();"));
    assert!(patched.contains("export global CustomBrand"));
    assert!(patched.contains("\"New Heading\""));
    assert!(patched.contains("color: #2563eb;"));
    assert!(patched.contains("\"Apply Changes\""));
}
