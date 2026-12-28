use rux_ast::document::RuxDocument;
use rux_ast::theme::ShadowToken;
use rux_ast::widget::{
    AnimatedProperty, AnimationDefinition, AnimationKeyframe, AnimationLoopMode, AnimationTrigger,
    EventHandler, InterpolationCurve, PropertyValue, WidgetBindings, WidgetEvents, WidgetNode,
    WidgetProperties, WidgetType,
};
use rux_codegen::plugin::{CodeGenerator, CodegenOptions, TargetFramework};
use rux_codegen::plugins::dioxus::DioxusPlugin;
use rux_codegen::plugins::egui::EguiPlugin;
use rux_codegen::plugins::iced::IcedPlugin;
use rux_codegen::plugins::slint::SlintPlugin;
use rux_codegen::view::generate_theme_file;

fn make_doc(root: WidgetNode) -> RuxDocument {
    let mut doc = RuxDocument::default();
    doc.root = root;
    doc
}

fn empty_node(id: &str, widget_type: WidgetType) -> WidgetNode {
    WidgetNode {
        id: id.to_string(),
        widget_type,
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
fn test_part2_theme_rs_full_tokens_and_framework_helpers() {
    let mut doc = make_doc(empty_node("root", WidgetType::VBox));
    doc.theme.shadows.push(ShadowToken {
        name: "card_shadow".to_string(),
        offset_x: 0.0,
        offset_y: 6.0,
        blur_radius: 18.0,
        spread_radius: 1.0,
        color: "rgba(0,0,0,0.4)".to_string(),
    });
    doc.theme.spacing.md = 20.0;

    let iced_theme = generate_theme_file(&doc, TargetFramework::Iced);
    assert_eq!(iced_theme.filename, "theme.rs");
    assert!(iced_theme.content.contains("pub struct SpacingTokens"));
    assert!(iced_theme.content.contains("pub struct TypographyTokens"));
    assert!(iced_theme.content.contains("card_shadow"));
    assert!(iced_theme.content.contains("iced_palette_rgb"));
    assert!(iced_theme.content.contains("md: 20.0"));

    let egui_theme = generate_theme_file(&doc, TargetFramework::Egui);
    assert!(egui_theme.content.contains("egui_palette_rgb"));

    let slint_theme = generate_theme_file(&doc, TargetFramework::Slint);
    assert!(slint_theme.content.contains("slint_palette_tokens"));

    let dioxus_theme = generate_theme_file(&doc, TargetFramework::Dioxus);
    assert!(dioxus_theme.content.contains("to_css_variables"));
    assert!(dioxus_theme.content.contains("--rux-primary"));
}

#[test]
fn test_part2_event_wiring_across_all_rust_frameworks() {
    let mut root = empty_node("root", WidgetType::VBox);

    let mut btn = empty_node("submit_btn", WidgetType::Button);
    btn.properties.text = Some(PropertyValue::Static("Submit".to_string()));
    btn.events.on_click = Some(EventHandler {
        handler_name: "on_submit_form".to_string(),
        message: None,
        navigate_to: None,
    });
    btn.events.on_hover = Some(EventHandler {
        handler_name: "on_btn_hover".to_string(),
        message: None,
        navigate_to: None,
    });
    btn.events.on_focus = Some(EventHandler {
        handler_name: "on_btn_focus".to_string(),
        message: None,
        navigate_to: None,
    });

    let mut input = empty_node("email_input", WidgetType::TextInput);
    input.bindings.value = Some("email".to_string());
    input.events.on_change = Some(EventHandler {
        handler_name: "on_email_change".to_string(),
        message: None,
        navigate_to: None,
    });
    input.events.on_submit = Some(EventHandler {
        handler_name: "on_email_submit".to_string(),
        message: None,
        navigate_to: None,
    });

    root.children = vec![btn, input];
    let doc = make_doc(root);
    let events = rux_codegen::EventCollector::collect_document(&doc);
    let state = rux_codegen::StateInferenceEngine::infer_document(&doc);

    let iced = IcedPlugin::new()
        .generate(&doc, &state, &events, None, &CodegenOptions::default())
        .unwrap();
    assert!(iced.ui_generated_code.contains("on_press"));
    assert!(iced.ui_generated_code.contains("on_submit"));
    assert!(iced.ui_generated_code.contains("mouse_area"));
    assert!(iced.controller_code.contains("fn on_submit_form"));
    assert!(iced.controller_code.contains("fn on_email_submit"));

    let egui = EguiPlugin::new()
        .generate(&doc, &state, &events, None, &CodegenOptions::default())
        .unwrap();
    assert!(egui.ui_generated_code.contains("btn_res.hovered()"));
    assert!(egui.ui_generated_code.contains("btn_res.gained_focus()"));
    assert!(egui.ui_generated_code.contains("Key::Enter"));

    let slint = SlintPlugin::new()
        .generate(&doc, &state, &events, None, &CodegenOptions::default())
        .unwrap();
    let slint_ui = &slint.auxiliary_files[0].content;
    assert!(slint_ui.contains("accepted(val)"));
    assert!(slint_ui.contains("export global ThemeTokens"));
    assert!(slint
        .auxiliary_files
        .iter()
        .any(|f| f.filename == "theme.rs"));

    let dioxus = DioxusPlugin::new()
        .generate(&doc, &state, &events, None, &CodegenOptions::default())
        .unwrap();
    assert!(dioxus.ui_generated_code.contains("onmouseenter"));
    assert!(dioxus.ui_generated_code.contains("onfocus"));
    assert!(dioxus.ui_generated_code.contains("onkeydown"));
}

#[test]
fn test_part2_animation_keyframes_and_interpolation_codegen() {
    let mut root = empty_node("root", WidgetType::VBox);
    let mut btn = empty_node("hero_btn", WidgetType::Button);
    btn.properties.text = Some(PropertyValue::Static("Animate".to_string()));
    btn.animations = vec![AnimationDefinition {
        id: "fade_up".to_string(),
        trigger: AnimationTrigger::OnMount,
        property: AnimatedProperty::Opacity,
        from_value: serde_json::json!(0.0),
        to_value: serde_json::json!(1.0),
        duration_ms: 800.0,
        delay_ms: Some(150.0),
        curve: InterpolationCurve::EaseInOut,
        spring_stiffness: Some(200.0),
        spring_damping: Some(14.0),
        iterations: None,
        auto_reverse: None,
        keyframes: Some(vec![
            AnimationKeyframe {
                id: "k0".to_string(),
                time_ms: 0.0,
                value: serde_json::json!(0.0),
                easing: Some(InterpolationCurve::Linear),
            },
            AnimationKeyframe {
                id: "k1".to_string(),
                time_ms: 400.0,
                value: serde_json::json!(0.7),
                easing: Some(InterpolationCurve::EaseOut),
            },
            AnimationKeyframe {
                id: "k2".to_string(),
                time_ms: 800.0,
                value: serde_json::json!(1.0),
                easing: Some(InterpolationCurve::Spring),
            },
        ]),
        loop_mode: Some(AnimationLoopMode::PingPong),
    }];
    root.children = vec![btn];

    let doc = make_doc(root);
    let iced = IcedPlugin::new()
        .generate(&doc, &[], &[], None, &CodegenOptions::default())
        .unwrap();
    let anim_rs = iced
        .auxiliary_files
        .iter()
        .find(|f| f.filename == "animations.rs")
        .expect("animations.rs must be emitted for animated doc");
    assert!(anim_rs.content.contains("pub fn evaluate_easing"));
    assert!(anim_rs.content.contains("pub fn interpolate_keyframes"));
    assert!(anim_rs.content.contains("LoopMode::PingPong"));
    assert!(anim_rs.content.contains("sample_hero_btn_fade_up_0"));
    assert!(syn::parse_file(&anim_rs.content).is_ok());

    let slint = SlintPlugin::new()
        .generate(&doc, &[], &[], None, &CodegenOptions::default())
        .unwrap();
    assert!(slint.auxiliary_files[0]
        .content
        .contains("animate opacity { duration: 800ms; delay: 150ms; easing: ease-in-out; }"));
    assert!(slint
        .auxiliary_files
        .iter()
        .any(|f| f.filename == "animations.rs"));

    let dioxus = DioxusPlugin::new()
        .generate(&doc, &[], &[], None, &CodegenOptions::default())
        .unwrap();
    let anim_css = dioxus
        .auxiliary_files
        .iter()
        .find(|f| f.filename == "animations.css")
        .expect("animations.css must be emitted for Dioxus");
    assert!(anim_css.content.contains("@keyframes rux_hero_btn_fade_up"));
    assert!(dioxus.ui_generated_code.contains("rux_hero_btn_fade_up"));
}
