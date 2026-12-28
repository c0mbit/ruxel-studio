use rux_ast::document::{ComponentDefinition, I18nConfig, RuxDocument, ScreenDefinition};
use rux_ast::widget::{
    ConditionalBranch, EventHandler, PropertyValue, WidgetEvents, WidgetNode, WidgetProperties,
    WidgetType,
};
use rux_codegen::patcher::{
    is_safe_relative_path, is_within_base, resolve_widget_file_path, AstPatcher,
};
use rux_codegen::plugins::dioxus::DioxusPlugin;
use rux_codegen::plugins::slint::SlintPlugin;
use rux_codegen::view::generate_localization_files;
use rux_codegen::{CodegenOptions, PluginRegistry, TargetFramework};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[test]
fn ast_patcher_ignores_fake_markers_in_comments_raw_strings_and_cfg_test() {
    let source = concat!(
        "const _FAKE: &str = r#\"rsx! { div { \"Fake\" } } inherits Window { }\"#;\n",
        "#[cfg(test)]\n",
        "fn view() {\n",
        "    let _ = text(\"Old\");\n",
        "}\n",
        "#[cfg(feature = \"gui\")]\n",
        "pub fn view(state: &AppState) -> iced::Element<'static, ()> {\n",
        "    let x = match state.mode {\n",
        "        Some(v) if v > 0 => text(\"Old\"),\n",
        "        _ => text(\"Fallback\"),\n",
        "    };\n",
        "    column![x, text(\"Bracket ] inside string\")].into()\n",
        "}"
    );

    let patched = AstPatcher::patch_property_with_hint(
        source,
        "missing_id",
        "text",
        &PropertyValue::Static("Updated \"Title\"".to_string()),
        Some("Old"),
    )
    .expect("patch should succeed without trailing newline");

    let prod_pos = patched.find("#[cfg(feature = \"gui\")]").unwrap();
    let test_part = &patched[..prod_pos];
    let prod_part = &patched[prod_pos..];
    assert!(test_part.contains("text(\"Old\")"));
    assert!(prod_part.contains("text(\"Updated \\\"Title\\\"\")"));
    assert!(patched.contains("inherits Window"));
    syn::parse_file(&patched).expect("patched Rust must remain syntactically valid");
}

#[test]
fn ast_patcher_append_widget_skips_brackets_in_strings_and_comments() {
    let source = concat!(
        "pub fn view() {\n",
        "    column![\n",
        "        text(\"literal ] bracket\"),\n",
        "        button(text(\"Save\"))\n",
        "    ]\n",
        "}"
    );
    let new_widget = WidgetNode {
        id: "extra_lbl".to_string(),
        widget_type: WidgetType::Label,
        properties: WidgetProperties {
            text: Some(PropertyValue::Static("Added \"Item\"".to_string())),
            ..Default::default()
        },
        ..Default::default()
    };
    let appended = AstPatcher::append_widget(source, &new_widget, TargetFramework::Iced)
        .expect("append should locate real closing bracket");
    assert!(appended.contains("text(\"literal ] bracket\")"));
    assert!(appended.contains("text(\"Added \\\"Item\\\"\")"));
    syn::parse_file(&appended).expect("appended Rust must remain syntactically valid");
}

#[test]
fn dioxus_scanner_handles_nested_comments_raw_strings_char_literals_and_cfg_test() {
    let source = concat!(
        "const _NOISE: &str = r##\"rsx! { div { \"Fake }\" } }\"##;\n",
        "#[cfg(test)]\n",
        "pub fn App() -> Element {\n",
        "    rsx! { button { \"Target\" } }\n",
        "}\n",
        "pub fn AppUi() -> Element {\n",
        "    let _ch = '{';\n",
        "    let _q = '\"';\n",
        "    rsx! {\n",
        "        /* outer /* nested { } */ still comment */\n",
        "        div {\n",
        "            button { \"Target\" }\n",
        "        }\n",
        "    }\n",
        "}"
    );

    let patched = DioxusPlugin::patch_dioxus_property(
        source,
        "text",
        &PropertyValue::Static("Real \"Button\"".to_string()),
        Some("Target"),
    )
    .expect("dioxus patch should target AppUi");

    let app_ui_pos = patched.find("pub fn AppUi()").unwrap();
    assert!(patched[..app_ui_pos].contains("button { \"Target\" }"));
    assert!(patched[app_ui_pos..].contains("button { \"Real \\\"Button\\\"\" }"));
    assert!(patched.contains("/* outer /* nested { } */ still comment */"));
}

#[test]
fn slint_parser_handles_hostile_comments_semicolons_in_strings_and_no_trailing_newline() {
    let source = concat!(
        "/* export component Fake { Text { text: \"Nope\"; } } */\n",
        "global Theme { out property <string> msg: \"a; {b}\"; }\n",
        "export component MainWindow inherits Window {\n",
        "    callback ping();\n",
        "    ping => { debug(\"x } y\"); }\n",
        "    VerticalBox {\n",
        "        if true : Text {\n",
        "            text: \"Hello; {World}\";\n",
        "        }\n",
        "    }\n",
        "}"
    );

    assert!(SlintPlugin::is_slint_source(source));
    let patched = SlintPlugin::patch_slint_property(
        source,
        "text",
        &PropertyValue::Static("Updated; \"Text\"".to_string()),
        Some("Hello; {World}"),
    )
    .expect("slint patch should handle semicolons and braces inside strings");

    assert!(patched.contains("text: \"Updated; \\\"Text\\\"\";"));
    assert!(patched.contains("global Theme { out property <string> msg: \"a; {b}\"; }"));
    assert!(patched.contains("ping => { debug(\"x } y\"); }"));
}

#[test]
fn path_traversal_rejected_in_multi_file_patch_and_generators() {
    let base_dir = std::env::temp_dir().join(format!(
        "ruxel_audit2_traversal_{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&base_dir).unwrap();

    let mut doc = RuxDocument::default();
    doc.components.insert(
        "EvilComp".to_string(),
        ComponentDefinition {
            name: "EvilComp".to_string(),
            root: WidgetNode {
                id: "evil_btn".to_string(),
                widget_type: WidgetType::Button,
                ..Default::default()
            },
            file_path: Some("../../escape.rs".to_string()),
            description: None,
            props: Vec::new(),
        },
    );

    assert_eq!(
        resolve_widget_file_path(&base_dir, &doc, "evil_btn", TargetFramework::Iced),
        None
    );
    let err = AstPatcher::patch_multi_file(
        &base_dir,
        &doc,
        "evil_btn",
        "text",
        &PropertyValue::Static("boom".to_string()),
        TargetFramework::Iced,
    );
    assert!(err.is_err());

    let registry = PluginRegistry::new();
    for fw in [TargetFramework::Iced, TargetFramework::Egui] {
        let output = registry
            .generate(fw, &doc, None, &CodegenOptions::default())
            .expect("codegen should sanitize unsafe component file_path");
        for aux in &output.auxiliary_files {
            assert!(!aux.filename.contains(".."));
            assert!(!Path::new(&aux.filename).is_absolute());
        }
    }

    let mut locales = BTreeMap::new();
    let mut en = BTreeMap::new();
    en.insert("hello".to_string(), "world".to_string());
    locales.insert("../../pwn".to_string(), en);
    doc.i18n = Some(I18nConfig {
        default_locale: "en-US".to_string(),
        locales,
    });
    for file in generate_localization_files(&doc) {
        assert!(!file.filename.contains(".."));
        assert!(!Path::new(&file.filename).is_absolute());
    }

    let _ = fs::remove_dir_all(&base_dir);
}

#[test]
fn path_helpers_handle_verbatim_prefix_mixed_separators_and_new_files() {
    let base_dir = std::env::temp_dir().join(format!(
        "ruxel_audit3_paths_{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&base_dir).unwrap();
    let canon_base = base_dir.canonicalize().unwrap();

    assert!(is_safe_relative_path(Path::new("theme.rs")));
    assert!(is_safe_relative_path(Path::new("router.rs")));
    assert!(is_safe_relative_path(Path::new(
        r"src/components\new_card.rs"
    )));
    assert!(!is_safe_relative_path(Path::new(r"..\escape.rs")));
    assert!(!is_safe_relative_path(Path::new(r"src\..\escape.rs")));
    assert!(!is_safe_relative_path(Path::new(r"C:\Windows\system.rs")));
    assert!(!is_safe_relative_path(Path::new(r"C:relative.rs")));

    let mixed_new_file = base_dir.join(r"src/components\new_card.rs");
    assert!(is_within_base(&canon_base, &mixed_new_file));
    assert!(is_within_base(&base_dir, &canon_base.join("theme.rs")));
    assert!(is_within_base(&base_dir, &canon_base.join("router.rs")));
    assert!(!is_within_base(&base_dir, Path::new(r"..\escape.rs")));

    let _ = fs::remove_dir_all(&base_dir);
}

fn build_comprehensive_syntax_fixture() -> RuxDocument {
    let mut doc = RuxDocument::default();
    doc.metadata.app_name = "SyntaxGate \"App\"\nLine2".to_string();
    doc.theme.typography.body_medium.font_family = "Inter \"Mono\"\nTest".to_string();

    doc.components.insert(
        "MetricCard".to_string(),
        ComponentDefinition {
            name: "MetricCard".to_string(),
            root: WidgetNode {
                id: "metric_card_root".to_string(),
                widget_type: WidgetType::VBox,
                children: vec![WidgetNode {
                    id: "metric_label".to_string(),
                    widget_type: WidgetType::Label,
                    properties: WidgetProperties {
                        text: Some(PropertyValue::Static("KPI \"42\"".to_string())),
                        ..Default::default()
                    },
                    ..Default::default()
                }],
                ..Default::default()
            },
            file_path: None,
            description: Some("Card prefab".to_string()),
            props: Vec::new(),
        },
    );

    let root = WidgetNode {
        id: "root_scroll".to_string(),
        widget_type: WidgetType::ScrollPane,
        properties: WidgetProperties {
            scroll_direction: Some("both".to_string()),
            ..Default::default()
        },
        children: vec![
            WidgetNode {
                id: "horiz_scroll".to_string(),
                widget_type: WidgetType::ScrollPane,
                properties: WidgetProperties {
                    scroll_direction: Some("horizontal".to_string()),
                    ..Default::default()
                },
                children: vec![WidgetNode {
                    id: "tip_wrap".to_string(),
                    widget_type: WidgetType::Tooltip,
                    properties: WidgetProperties {
                        tooltip_text: Some("Helpful \"tip\"".to_string()),
                        tooltip_position: Some("bottom".to_string()),
                        ..Default::default()
                    },
                    children: vec![WidgetNode {
                        id: "prefab_slot".to_string(),
                        widget_type: WidgetType::CustomComponent,
                        properties: WidgetProperties {
                            custom_type: Some("MetricCard".to_string()),
                            ..Default::default()
                        },
                        ..Default::default()
                    }],
                    ..Default::default()
                }],
                ..Default::default()
            },
            WidgetNode {
                id: "main_tabs".to_string(),
                widget_type: WidgetType::TabPane,
                properties: WidgetProperties {
                    tabs: vec!["Overview".to_string(), "Details".to_string()],
                    active_tab: Some(1),
                    ..Default::default()
                },
                children: vec![
                    WidgetNode {
                        id: "tab_grid".to_string(),
                        widget_type: WidgetType::Grid,
                        properties: WidgetProperties {
                            grid_columns: Some(2),
                            ..Default::default()
                        },
                        children: vec![
                            WidgetNode {
                                id: "cell_a".to_string(),
                                widget_type: WidgetType::Label,
                                properties: WidgetProperties {
                                    text: Some(PropertyValue::Static("Cell A".to_string())),
                                    ..Default::default()
                                },
                                ..Default::default()
                            },
                            WidgetNode {
                                id: "cell_b".to_string(),
                                widget_type: WidgetType::Button,
                                properties: WidgetProperties {
                                    text: Some(PropertyValue::Static("Go Settings".to_string())),
                                    ..Default::default()
                                },
                                events: WidgetEvents {
                                    on_click: Some(EventHandler {
                                        handler_name: "open_settings".to_string(),
                                        message: None,
                                        navigate_to: Some("settings".to_string()),
                                    }),
                                    ..Default::default()
                                },
                                ..Default::default()
                            },
                        ],
                        ..Default::default()
                    },
                    WidgetNode {
                        id: "data_tbl".to_string(),
                        widget_type: WidgetType::DataGrid,
                        properties: WidgetProperties {
                            text: Some(PropertyValue::Static("Events".to_string())),
                            ..Default::default()
                        },
                        ..Default::default()
                    },
                ],
                ..Default::default()
            },
            WidgetNode {
                id: "bool_switcher".to_string(),
                widget_type: WidgetType::ConditionalNode,
                properties: WidgetProperties {
                    condition: Some("state.is_ready".to_string()),
                    ..Default::default()
                },
                active_branch: Some("true".to_string()),
                branches: vec![
                    ConditionalBranch {
                        id: "true".to_string(),
                        label: "true".to_string(),
                        condition_expr: Some("true".to_string()),
                        children: vec![WidgetNode {
                            id: "ready_lbl".to_string(),
                            widget_type: WidgetType::Label,
                            properties: WidgetProperties {
                                text: Some(PropertyValue::Static("Ready".to_string())),
                                ..Default::default()
                            },
                            ..Default::default()
                        }],
                    },
                    ConditionalBranch {
                        id: "false".to_string(),
                        label: "false".to_string(),
                        condition_expr: Some("false".to_string()),
                        children: vec![WidgetNode {
                            id: "pending_lbl".to_string(),
                            widget_type: WidgetType::Label,
                            properties: WidgetProperties {
                                text: Some(PropertyValue::Static("Pending".to_string())),
                                ..Default::default()
                            },
                            ..Default::default()
                        }],
                    },
                ],
                ..Default::default()
            },
            WidgetNode {
                id: "enum_switcher".to_string(),
                widget_type: WidgetType::ConditionalNode,
                properties: WidgetProperties {
                    condition: Some("state.load_state".to_string()),
                    ..Default::default()
                },
                active_branch: Some("loading".to_string()),
                branches: vec![
                    ConditionalBranch {
                        id: "loading".to_string(),
                        label: "Loading".to_string(),
                        condition_expr: Some("LoadState::Loading".to_string()),
                        children: vec![WidgetNode {
                            id: "enum_load_lbl".to_string(),
                            widget_type: WidgetType::Label,
                            properties: WidgetProperties {
                                text: Some(PropertyValue::Static("Loading...".to_string())),
                                ..Default::default()
                            },
                            ..Default::default()
                        }],
                    },
                    ConditionalBranch {
                        id: "error".to_string(),
                        label: "Error".to_string(),
                        condition_expr: Some("LoadState::Error".to_string()),
                        children: vec![WidgetNode {
                            id: "enum_err_lbl".to_string(),
                            widget_type: WidgetType::Label,
                            properties: WidgetProperties {
                                text: Some(PropertyValue::Static("Error".to_string())),
                                ..Default::default()
                            },
                            ..Default::default()
                        }],
                    },
                    ConditionalBranch {
                        id: "success".to_string(),
                        label: "Success".to_string(),
                        condition_expr: Some("LoadState::Success".to_string()),
                        children: vec![WidgetNode {
                            id: "enum_ok_lbl".to_string(),
                            widget_type: WidgetType::Label,
                            properties: WidgetProperties {
                                text: Some(PropertyValue::Static("Success".to_string())),
                                ..Default::default()
                            },
                            ..Default::default()
                        }],
                    },
                ],
                ..Default::default()
            },
        ],
        ..Default::default()
    };

    doc.root = root.clone();
    doc.active_screen = Some("home".to_string());
    doc.screens = vec![
        ScreenDefinition {
            id: "home".to_string(),
            name: "Home".to_string(),
            route: "/".to_string(),
            transition: None,
            root,
        },
        ScreenDefinition {
            id: "settings".to_string(),
            name: "Settings".to_string(),
            route: "/settings\"quoted".to_string(),
            transition: None,
            root: WidgetNode {
                id: "settings_root".to_string(),
                widget_type: WidgetType::VBox,
                ..Default::default()
            },
        },
    ];
    doc
}

#[test]
fn generated_rust_syntax_gate_passes_for_iced_egui_and_dioxus() {
    let showcase_json = include_str!("../../../examples/v080_studio_showcase/app.rux");
    let showcase_doc = RuxDocument::from_json(showcase_json).expect("showcase app.rux valid");
    let comprehensive_doc = build_comprehensive_syntax_fixture();

    let registry = PluginRegistry::new();
    let frameworks = [
        TargetFramework::Iced,
        TargetFramework::Egui,
        TargetFramework::Dioxus,
    ];

    for (fixture_name, doc) in [
        ("v080_studio_showcase", &showcase_doc),
        ("comprehensive_syntax_fixture", &comprehensive_doc),
    ] {
        for fw in frameworks {
            let output = registry
                .generate(fw, doc, None, &CodegenOptions::default())
                .unwrap_or_else(|e| {
                    panic!("codegen failed for {} / {:?}: {}", fixture_name, fw, e)
                });

            syn::parse_file(&output.ui_generated_code).unwrap_or_else(|e| {
                panic!(
                    "ui_generated.rs invalid for {} / {:?}: {}\n{}",
                    fixture_name, fw, e, output.ui_generated_code
                )
            });
            syn::parse_file(&output.controller_code).unwrap_or_else(|e| {
                panic!(
                    "controller.rs invalid for {} / {:?}: {}\n{}",
                    fixture_name, fw, e, output.controller_code
                )
            });
            for aux in &output.auxiliary_files {
                if aux.filename.ends_with(".rs") {
                    syn::parse_file(&aux.content).unwrap_or_else(|e| {
                        panic!(
                            "auxiliary {} invalid for {} / {:?}: {}\n{}",
                            aux.filename, fixture_name, fw, e, aux.content
                        )
                    });
                }
            }
        }
    }
}
