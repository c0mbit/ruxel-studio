use crate::controller_merge::{generate_initial_controller, merge_controller};
use crate::error::CodegenError;
use crate::events::{generate_ui_message_tokens, BoundEvent};
use crate::generator::CodegenDiagnostic;
use crate::handler::generate_ui_handler_tokens;
use crate::plugin::{
    CodeGenerator, CodegenOptions, CodegenOutput, FrameworkProfile, GeneratedFile, TargetFramework,
};
use crate::sanitizer::{make_ident, to_snake_case};
use crate::state::{generate_app_state_tokens, InferredField};
use crate::view::generate_widget_ids_tokens;
use proc_macro2::TokenStream;
use quote::quote;
use rux_ast::document::RuxDocument;
use rux_ast::ui_model::UiModel;
use rux_ast::widget::{WidgetNode, WidgetType};
use syn::File;
fn get_gap(node: &WidgetNode) -> f64 {
    UiModel::resolve_node_metrics(node).gap
}
pub struct DioxusPlugin;
impl DioxusPlugin {
    pub fn new() -> Self {
        Self
    }
    fn generate_widget_rsx(&self, node: &WidgetNode, events: &[BoundEvent]) -> TokenStream {
        let child_rsx: Vec<TokenStream> = node
            .children
            .iter()
            .map(|child| self.generate_widget_rsx(child, events))
            .collect();
        match node.widget_type {
            WidgetType::VBox
            | WidgetType::AnchorPane
            | WidgetType::BorderPane
            | WidgetType::SplitPane
            | WidgetType::Accordion => {
                let gap = get_gap(node);
                let style = format!("display: flex; flex-direction: column; gap: {}px;", gap);
                quote! {
                    div {
                        style: #style,
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::Grid => {
                let cols = node.properties.grid_columns.unwrap_or(2).max(1);
                let gap = get_gap(node);
                let style = format!(
                    "display: grid; grid-template-columns: repeat({}, minmax(0, 1fr)); gap: {}px;",
                    cols, gap
                );
                quote! {
                    div {
                        style: #style,
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::TabPane => {
                let tabs = if node.properties.tabs.is_empty() {
                    vec!["Tab 1".to_string(), "Tab 2".to_string()]
                } else {
                    node.properties.tabs.clone()
                };
                let tab_buttons: Vec<TokenStream> = tabs
                    .iter()
                    .map(|label| quote! { button { #label } })
                    .collect();
                quote! {
                    div {
                        style: "display: flex; flex-direction: column; gap: 8px;",
                        div {
                            style: "display: flex; flex-direction: row; gap: 4px;",
                            #(#tab_buttons)*
                        }
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::Tooltip => {
                let tip_text = node.properties.tooltip_text.as_deref().unwrap_or("Tooltip");
                quote! {
                    div {
                        title: #tip_text,
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::HBox => {
                let gap = get_gap(node);
                let style = format!("display: flex; flex-direction: row; gap: {}px;", gap);
                quote! {
                    div {
                        style: #style,
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::ScrollPane => {
                quote! {
                    div {
                        style: "overflow-y: auto; display: flex; flex-direction: column; gap: 8px;",
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::Button => {
                let btn_text = node.properties.text.as_deref().unwrap_or(node.id.as_str());
                let on_click_handler = events.iter().find(|ev| {
                    ev.widget_id == node.id
                        && (ev.event_kind == "on_click" || ev.event_kind == "on_press")
                });
                let on_hover_handler = events
                    .iter()
                    .find(|ev| ev.widget_id == node.id && ev.event_kind == "on_hover");
                let on_focus_handler = events
                    .iter()
                    .find(|ev| ev.widget_id == node.id && ev.event_kind == "on_focus");
                let click_attr = if let Some(ev) = on_click_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        onclick: {
                            let mut state = state.clone();
                            let mut handler = handler.clone();
                            move |_| {
                                handler.dispatch(&mut state, UiMessage::#msg_variant);
                            }
                        },
                    }
                } else {
                    quote! {}
                };
                let hover_attr = if let Some(ev) = on_hover_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        onmouseenter: {
                            let mut state = state.clone();
                            let mut handler = handler.clone();
                            move |_| {
                                handler.dispatch(&mut state, UiMessage::#msg_variant);
                            }
                        },
                    }
                } else {
                    quote! {}
                };
                let focus_attr = if let Some(ev) = on_focus_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        onfocus: {
                            let mut state = state.clone();
                            let mut handler = handler.clone();
                            move |_| {
                                handler.dispatch(&mut state, UiMessage::#msg_variant);
                            }
                        },
                    }
                } else {
                    quote! {}
                };
                let anim_style_attr = if node.animations.is_empty() {
                    quote! {}
                } else {
                    let css_anim = node
                        .animations
                        .iter()
                        .map(|a| {
                            let delay = a.delay_ms.unwrap_or(0.0).round() as i64;
                            let dur = a.duration_ms.max(1.0).round() as i64;
                            let name =
                                format!("rux_{}_{}", to_snake_case(&node.id), to_snake_case(&a.id));
                            format!("{} {}ms ease {}ms", name, dur, delay)
                        })
                        .collect::<Vec<_>>()
                        .join(", ");
                    let style_str = format!("animation: {};", css_anim);
                    quote! { style: #style_str, }
                };
                quote! {
                    button {
                        #anim_style_attr
                        #click_attr
                        #hover_attr
                        #focus_attr
                        #btn_text
                    }
                }
            }
            WidgetType::Label => {
                if let Some(binding) = &node.bindings.value {
                    let field_ident = make_ident(&to_snake_case(binding));
                    quote! {
                        span {
                            format!("{}", state.#field_ident)
                        }
                    }
                } else {
                    let txt = node.properties.text.as_deref().unwrap_or(node.id.as_str());
                    quote! {
                        span {
                            #txt
                        }
                    }
                }
            }
            WidgetType::TextInput => {
                let field_ident = if let Some(binding) = &node.bindings.value {
                    make_ident(&to_snake_case(binding))
                } else {
                    make_ident(&to_snake_case(&node.id))
                };
                let on_input_handler = events.iter().find(|ev| {
                    ev.widget_id == node.id
                        && (ev.event_kind == "on_change" || ev.event_kind == "on_input")
                });
                let on_submit_handler = events
                    .iter()
                    .find(|ev| ev.widget_id == node.id && ev.event_kind == "on_submit");
                let on_focus_handler = events
                    .iter()
                    .find(|ev| ev.widget_id == node.id && ev.event_kind == "on_focus");
                let oninput_attr = if let Some(ev) = on_input_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        oninput: {
                            let mut state = state.clone();
                            let mut handler = handler.clone();
                            move |evt: FormEvent| {
                                handler.dispatch(&mut state, UiMessage::#msg_variant(evt.value()));
                            }
                        },
                    }
                } else {
                    quote! {}
                };
                let onkeydown_attr = if let Some(ev) = on_submit_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        onkeydown: {
                            let mut state = state.clone();
                            let mut handler = handler.clone();
                            move |evt: KeyboardEvent| {
                                if evt.key() == Key::Enter {
                                    handler.dispatch(&mut state, UiMessage::#msg_variant(state.#field_ident.clone()));
                                }
                            }
                        },
                    }
                } else {
                    quote! {}
                };
                let onfocus_attr = if let Some(ev) = on_focus_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        onfocus: {
                            let mut state = state.clone();
                            let mut handler = handler.clone();
                            move |_| {
                                handler.dispatch(&mut state, UiMessage::#msg_variant);
                            }
                        },
                    }
                } else {
                    quote! {}
                };
                quote! {
                    input {
                        r#type: "text",
                        value: format!("{}", state.#field_ident),
                        #oninput_attr
                        #onkeydown_attr
                        #onfocus_attr
                    }
                }
            }
            WidgetType::Checkbox => {
                let label = node.properties.text.as_deref().unwrap_or(node.id.as_str());
                let field_ident = if let Some(binding) = &node.bindings.value {
                    make_ident(&to_snake_case(binding))
                } else {
                    make_ident(&to_snake_case(&node.id))
                };
                let on_toggle_handler = events.iter().find(|ev| {
                    ev.widget_id == node.id
                        && (ev.event_kind == "on_change" || ev.event_kind == "on_click")
                });
                if let Some(ev) = on_toggle_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        label {
                            input {
                                r#type: "checkbox",
                                checked: state.#field_ident,
                                onchange: {
                                    let mut state = state.clone();
                                    let mut handler = handler.clone();
                                    move |evt: FormEvent| {
                                        let is_checked = evt.value() == "true";
                                        handler.dispatch(&mut state, UiMessage::#msg_variant(is_checked));
                                    }
                                }
                            },
                            #label
                        }
                    }
                } else {
                    quote! {
                        label {
                            input {
                                r#type: "checkbox",
                                checked: state.#field_ident,
                            },
                            #label
                        }
                    }
                }
            }
            WidgetType::RadioButton => {
                let label = node.properties.text.as_deref().unwrap_or(node.id.as_str());
                let field_ident = if let Some(binding) = &node.bindings.value {
                    make_ident(&to_snake_case(binding))
                } else {
                    make_ident(&to_snake_case(&node.id))
                };
                quote! {
                    label {
                        input {
                            r#type: "radio",
                            name: "radio_group",
                            checked: state.#field_ident,
                        },
                        #label
                    }
                }
            }
            WidgetType::Slider => {
                let min_str = format!("{}", node.properties.min_value.unwrap_or(0.0));
                let max_str = format!("{}", node.properties.max_value.unwrap_or(100.0));
                let field_ident = if let Some(binding) = &node.bindings.value {
                    make_ident(&to_snake_case(binding))
                } else {
                    make_ident(&to_snake_case(&node.id))
                };
                let on_change_handler = events
                    .iter()
                    .find(|ev| ev.widget_id == node.id && ev.event_kind == "on_change");
                if let Some(ev) = on_change_handler {
                    let msg_variant = make_ident(&ev.message_variant);
                    quote! {
                        input {
                            r#type: "range",
                            min: #min_str,
                            max: #max_str,
                            value: format!("{}", state.#field_ident),
                            oninput: {
                                let mut state = state.clone();
                                let mut handler = handler.clone();
                                move |evt: FormEvent| {
                                    if let Ok(v) = evt.value().parse::<f64>() {
                                        handler.dispatch(&mut state, UiMessage::#msg_variant(v));
                                    }
                                }
                            }
                        }
                    }
                } else {
                    quote! {
                        input {
                            r#type: "range",
                            min: #min_str,
                            max: #max_str,
                            value: format!("{}", state.#field_ident),
                        }
                    }
                }
            }
            WidgetType::ProgressBar => {
                let field_ident = if let Some(binding) = &node.bindings.value {
                    make_ident(&to_snake_case(binding))
                } else {
                    make_ident(&to_snake_case(&node.id))
                };
                quote! {
                    progress {
                        value: format!("{}", state.#field_ident),
                        max: "1.0",
                    }
                }
            }
            WidgetType::ComboBox => {
                quote! {
                    select {}
                }
            }
            WidgetType::DataGrid => {
                quote! {
                    table {
                        style: "width: 100%; border-collapse: collapse;",
                        tbody {
                            #(#child_rsx)*
                        }
                    }
                }
            }
            WidgetType::Chart => {
                quote! {
                    div {
                        style: "width: 100%; height: 300px; display: flex; align-items: center; justify-content: center; background: #f4f4f4;",
                        "Chart Widget"
                    }
                }
            }
            WidgetType::TreeView => {
                quote! {
                    ul {
                        style: "list-style-type: none; padding-left: 16px;",
                        #(#child_rsx)*
                    }
                }
            }
            WidgetType::Viewport3D => {
                quote! {
                    canvas {
                        style: "width: 100%; height: 100%; display: block;"
                    }
                }
            }
            WidgetType::CustomComponent => {
                let comp_name = node
                    .properties
                    .custom_type
                    .as_deref()
                    .unwrap_or("CustomComponent");
                let pascal = crate::sanitizer::to_pascal_case(comp_name);
                let comp_ident: TokenStream =
                    syn::parse_str(&pascal).unwrap_or_else(|_| quote!(#pascal));
                quote! {
                    #comp_ident {}
                }
            }
            WidgetType::Image => {
                let img_path = node
                    .properties
                    .image_path
                    .as_deref()
                    .unwrap_or("assets/image.png");
                quote! {
                    img {
                        src: #img_path
                    }
                }
            }
            WidgetType::ConditionalNode => {
                let cond_str = node.properties.condition.as_deref().unwrap_or("true");
                if !node.branches.is_empty() {
                    let is_bool_pair = node.branches.len() == 2
                        && node
                            .branches
                            .iter()
                            .any(|b| b.id == "true" || b.label.eq_ignore_ascii_case("true"))
                        && node
                            .branches
                            .iter()
                            .any(|b| b.id == "false" || b.label.eq_ignore_ascii_case("false"));
                    if is_bool_pair {
                        let clean_cond = cond_str.strip_prefix("if ").unwrap_or(cond_str);
                        let cond_tokens: TokenStream =
                            syn::parse_str(clean_cond).unwrap_or_else(|_| quote!(#clean_cond));
                        let then_branch = node
                            .branches
                            .iter()
                            .find(|b| b.id == "true" || b.label.eq_ignore_ascii_case("true"))
                            .unwrap();
                        let else_branch = node
                            .branches
                            .iter()
                            .find(|b| b.id == "false" || b.label.eq_ignore_ascii_case("false"))
                            .unwrap();
                        let then_rsx: Vec<TokenStream> = then_branch
                            .children
                            .iter()
                            .map(|c| self.generate_widget_rsx(c, events))
                            .collect();
                        let else_rsx: Vec<TokenStream> = else_branch
                            .children
                            .iter()
                            .map(|c| self.generate_widget_rsx(c, events))
                            .collect();
                        quote! {
                            if #cond_tokens {
                                #(#then_rsx)*
                            } else {
                                #(#else_rsx)*
                            }
                        }
                    } else {
                        let clean_expr = cond_str.strip_prefix("match ").unwrap_or(cond_str);
                        let expr_tokens: TokenStream =
                            syn::parse_str(clean_expr).unwrap_or_else(|_| quote!(state.status));
                        let arms: Vec<TokenStream> = node
                            .branches
                            .iter()
                            .map(|branch| {
                                let pat_str =
                                    branch.condition_expr.as_deref().unwrap_or(&branch.label);
                                let pat_tokens: TokenStream = syn::parse_str(pat_str)
                                    .unwrap_or_else(|_| {
                                        let id = make_ident(&branch.label);
                                        quote!(#id)
                                    });
                                let arm_rsx: Vec<TokenStream> = branch
                                    .children
                                    .iter()
                                    .map(|c| self.generate_widget_rsx(c, events))
                                    .collect();
                                quote! {
                                    #pat_tokens => rsx! { #(#arm_rsx)* },
                                }
                            })
                            .collect();
                        quote! {
                            match #expr_tokens {
                                #(#arms)*
                                _ => rsx! {},
                            }
                        }
                    }
                } else {
                    quote! {
                        div {
                            #(#child_rsx)*
                        }
                    }
                }
            }
            _ => {
                quote! {
                    div {}
                }
            }
        }
    }
}
impl Default for DioxusPlugin {
    fn default() -> Self {
        Self::new()
    }
}
impl CodeGenerator for DioxusPlugin {
    fn target_framework(&self) -> TargetFramework {
        TargetFramework::Dioxus
    }
    fn profile(&self) -> FrameworkProfile {
        FrameworkProfile {
            target_framework: TargetFramework::Dioxus,
            framework_name: "Dioxus".to_string(),
            version: "0.7".to_string(),
            language: "rust".to_string(),
            description:
                "Fullstack, cross-platform GUI framework for Rust with reactive RSX architecture."
                    .to_string(),
            ui_filename: "ui_generated.rs".to_string(),
            controller_filename: "controller.rs".to_string(),
        }
    }
    fn generate(
        &self,
        doc: &RuxDocument,
        state_fields: &[InferredField],
        events: &[BoundEvent],
        existing_controller: Option<&str>,
        _options: &CodegenOptions,
    ) -> Result<CodegenOutput, CodegenError> {
        let app_state_tokens = generate_app_state_tokens(state_fields);
        let ui_message_tokens = generate_ui_message_tokens(events);
        let ui_handler_tokens = generate_ui_handler_tokens(events);
        let widget_ids_tokens = generate_widget_ids_tokens(doc);
        let rsx_tree = self.generate_widget_rsx(&doc.root, events);
        let mut seen_pascal = std::collections::HashSet::new();
        let prefab_components: Vec<TokenStream> = doc
            .components
            .iter()
            .filter_map(|(comp_name, comp_def)| {
                let pascal = crate::sanitizer::to_pascal_case(comp_name);
                if !seen_pascal.insert(pascal.clone()) {
                    return None;
                }
                let comp_ident = make_ident(&pascal);
                let body = self.generate_widget_rsx(&comp_def.root, events);
                Some(quote! {
                    #[component]
                    pub fn #comp_ident() -> Element {
                        rsx! {
                            #body
                        }
                    }
                })
            })
            .collect();
        let component_tokens = quote! {
            #(#prefab_components)*
            #[component]
            pub fn AppUi<H: UiHandler + Clone + PartialEq + 'static>(
                state: AppState,
                handler: H,
            ) -> Element {
                rsx! {
                    #rsx_tree
                }
            }
        };
        let file_tokens = quote! {
            use dioxus::prelude::*;
            use serde::{Deserialize, Serialize};
            #app_state_tokens
            #ui_message_tokens
            #ui_handler_tokens
            #widget_ids_tokens
            #component_tokens
        };
        let syntax_file: File =
            syn::parse2(file_tokens).map_err(|e| CodegenError::SynParseError(format!("{}", e)))?;
        let ui_generated_code = if let Some(ref existing) = _options.existing_ui_code {
            if !existing.trim().is_empty() && existing.contains("rsx!") {
                Self::patch_dioxus_source(existing, doc)
                    .unwrap_or_else(|_| prettyplease::unparse(&syntax_file))
            } else {
                prettyplease::unparse(&syntax_file)
            }
        } else {
            prettyplease::unparse(&syntax_file)
        };
        let mut diagnostics = Vec::new();
        let controller_code = match existing_controller {
            Some(existing) if !existing.trim().is_empty() => {
                match merge_controller(existing, events) {
                    Ok(merged) => merged,
                    Err(err) => {
                        return Err(CodegenError::SynParseError(format!(
                            "Cannot overwrite controller.rs because existing code contains syntax errors: {}. Fix syntax errors before exporting.",
                            err
                        )));
                    }
                }
            }
            _ => generate_initial_controller(events),
        };
        diagnostics.push(CodegenDiagnostic {
            level: "info".to_string(),
            message: format!(
                "Successfully generated Dioxus 0.7 component ({} bytes) and controller ({} bytes)",
                ui_generated_code.len(),
                controller_code.len()
            ),
            widget_id: None,
        });
        let theme_file = crate::view::generate_theme_file(doc, TargetFramework::Dioxus);
        let mut auxiliary_files = vec![theme_file];
        if let Some(anim_file) =
            crate::animations::generate_animations_file(doc, TargetFramework::Dioxus)
        {
            auxiliary_files.push(anim_file);
        }
        let keyframes_css = crate::animations::generate_dioxus_keyframes_css(doc);
        if !keyframes_css.is_empty() {
            auxiliary_files.push(GeneratedFile {
                filename: "animations.css".to_string(),
                content: keyframes_css,
                file_type: "css".to_string(),
            });
        }
        Ok(CodegenOutput {
            ui_generated_filename: "ui_generated.rs".to_string(),
            ui_generated_code,
            controller_filename: "controller.rs".to_string(),
            controller_code,
            auxiliary_files,
            diagnostics,
            target_framework: TargetFramework::Dioxus,
            framework_version: "0.7".to_string(),
        })
    }
}
impl DioxusPlugin {
    pub fn has_real_rsx_block(source: &str) -> bool {
        find_rsx_brace_range(source).is_some()
    }

    pub fn patch_dioxus_source(
        existing_source: &str,
        doc: &RuxDocument,
    ) -> Result<String, CodegenError> {
        let Some((body_start, body_end)) = find_rsx_brace_range(existing_source) else {
            return Err(CodegenError::SynParseError(
                "Could not locate rsx! block in Dioxus source".to_string(),
            ));
        };

        let mut scanner = RsxSpanScanner::new(existing_source, body_start + 1, body_end);
        let elements = scanner.parse_elements();
        if elements.is_empty() {
            return Ok(existing_source.to_string());
        }

        let events = crate::events::EventCollector::collect_document(doc);
        let mut patches: Vec<crate::patcher::SourcePatch> = Vec::new();
        let target_root = &elements[0];
        let dioxus = DioxusPlugin::new();
        dioxus.collect_rsx_patches(
            existing_source,
            target_root,
            &doc.root,
            &events,
            &mut patches,
        );

        if patches.is_empty() {
            return Ok(existing_source.to_string());
        }

        let span_map = crate::patcher::SourceSpanMap::new(existing_source);
        span_map.apply_patches(patches)
    }

    pub fn patch_dioxus_property(
        existing_source: &str,
        property_name: &str,
        new_value: &rux_ast::widget::PropertyValue,
        hint_text: Option<&str>,
    ) -> Result<String, CodegenError> {
        let Some((body_start, body_end)) = find_rsx_brace_range(existing_source) else {
            return Err(CodegenError::SynParseError(
                "Could not locate rsx! block in Dioxus source".to_string(),
            ));
        };
        let mut scanner = RsxSpanScanner::new(existing_source, body_start + 1, body_end);
        let elements = scanner.parse_elements();

        let replacement = match new_value {
            rux_ast::widget::PropertyValue::Static(s) => {
                serde_json::to_string(s).unwrap_or_else(|_| format!("\"{}\"", s))
            }
            rux_ast::widget::PropertyValue::Binding(b) => b.clone(),
        };

        let found = find_rsx_property_span(&elements, existing_source, property_name, hint_text);
        if let Some(range) = found {
            let span_map = crate::patcher::SourceSpanMap::new(existing_source);
            return span_map
                .apply_patches(vec![crate::patcher::SourcePatch { range, replacement }]);
        }

        Err(CodegenError::WidgetNotFound(format!(
            "Property '{}' could not be mapped to an RSX span",
            property_name
        )))
    }

    fn collect_rsx_patches(
        &self,
        source: &str,
        elem: &RsxSpanElement,
        node: &WidgetNode,
        events: &[BoundEvent],
        patches: &mut Vec<crate::patcher::SourcePatch>,
    ) {
        if let Some(ref text_val) = node.properties.text {
            if matches!(
                node.widget_type,
                WidgetType::Button | WidgetType::Label | WidgetType::Checkbox
            ) {
                if let Some(ref span) = elem.text_literal_span {
                    let expected = match text_val {
                        rux_ast::widget::PropertyValue::Static(s) => {
                            serde_json::to_string(s).unwrap_or_else(|_| format!("\"{}\"", s))
                        }
                        rux_ast::widget::PropertyValue::Binding(b) => b.clone(),
                    };
                    if source[span.clone()] != expected {
                        patches.push(crate::patcher::SourcePatch {
                            range: span.clone(),
                            replacement: expected,
                        });
                    }
                }
            }
        }

        if let Some(ref img_path) = node.properties.image_path {
            if let Some(span) = elem.attr_value_spans.get("src") {
                let expected =
                    serde_json::to_string(img_path).unwrap_or_else(|_| format!("\"{}\"", img_path));
                if source[span.clone()] != expected {
                    patches.push(crate::patcher::SourcePatch {
                        range: span.clone(),
                        replacement: expected,
                    });
                }
            }
        }

        let min_len = elem.children.len().min(node.children.len());
        for i in 0..min_len {
            self.collect_rsx_patches(
                source,
                &elem.children[i],
                &node.children[i],
                events,
                patches,
            );
        }

        if node.children.len() > elem.children.len() && node.widget_type.is_container() {
            let mut insertion = String::new();
            for new_child in node.children.iter().skip(elem.children.len()) {
                let snippet = self.generate_widget_rsx(new_child, events).to_string();
                insertion.push_str(&format!("    {}\n", snippet));
            }
            if !insertion.is_empty() {
                patches.push(crate::patcher::SourcePatch {
                    range: elem.body_close_pos..elem.body_close_pos,
                    replacement: insertion,
                });
            }
        }
    }

    pub fn reverse_parse_rsx(code: &str) -> Result<WidgetNode, CodegenError> {
        let extracted = extract_rsx_body(code);
        let call_body: dioxus_rsx::CallBody =
            match syn2::parse_str::<dioxus_rsx::CallBody>(extracted) {
                Ok(b) => b,
                Err(_) => {
                    syn2::parse_str::<dioxus_rsx::CallBody>(&format!("{{\n{}\n}}", extracted))
                        .map_err(|e| {
                            CodegenError::SynParseError(format!(
                                "Failed to parse Dioxus RSX: {}",
                                e
                            ))
                        })?
                }
            };
        let mut counter = 0;
        let mut children = Vec::new();
        for root in &call_body.roots {
            if let Some(child_node) = body_node_to_widget_node(root, &mut counter) {
                children.push(child_node);
            }
        }
        if children.len() == 1 {
            Ok(children.remove(0))
        } else {
            Ok(WidgetNode {
                id: "div_root".to_string(),
                widget_type: WidgetType::VBox,
                slot: None,
                properties: rux_ast::widget::WidgetProperties::default(),
                layout: None,
                events: rux_ast::widget::WidgetEvents::default(),
                bindings: rux_ast::widget::WidgetBindings::default(),
                animations: Vec::new(),
                children,
                branches: Vec::new(),
                active_branch: None,
            })
        }
    }
    pub fn patch_dioxus_document(
        doc: &mut RuxDocument,
        code: &str,
        patches: &mut Vec<crate::reverse_parser::PropertyPatch>,
    ) -> Result<(), CodegenError> {
        let parsed_tree = Self::reverse_parse_rsx(code)?;
        Self::reconcile_dioxus_node(&mut doc.root, &parsed_tree, patches);
        Ok(())
    }
    fn reconcile_dioxus_node(
        target: &mut WidgetNode,
        parsed: &WidgetNode,
        patches: &mut Vec<crate::reverse_parser::PropertyPatch>,
    ) {
        if let Some(ref new_text) = parsed.properties.text {
            if target.properties.text.as_ref() != Some(new_text) {
                patches.push(crate::reverse_parser::PropertyPatch {
                    widget_id: target.id.clone(),
                    property_name: "text".to_string(),
                    old_value: target.properties.text.as_ref().map(|t| t.to_string()),
                    new_value: new_text.to_string(),
                });
                target.properties.text = Some(new_text.clone());
            }
        }
        if let Some(ref new_bg) = parsed.properties.background_color {
            if target.properties.background_color.as_ref() != Some(new_bg) {
                patches.push(crate::reverse_parser::PropertyPatch {
                    widget_id: target.id.clone(),
                    property_name: "background_color".to_string(),
                    old_value: target.properties.background_color.clone(),
                    new_value: new_bg.clone(),
                });
                target.properties.background_color = Some(new_bg.clone());
            }
        }
        if let Some(ref new_img) = parsed.properties.image_path {
            if target.properties.image_path.as_ref() != Some(new_img) {
                patches.push(crate::reverse_parser::PropertyPatch {
                    widget_id: target.id.clone(),
                    property_name: "image_path".to_string(),
                    old_value: target.properties.image_path.clone(),
                    new_value: new_img.clone(),
                });
                target.properties.image_path = Some(new_img.clone());
            }
        }
        if target.children.is_empty() && !parsed.children.is_empty() {
            target.children = parsed.children.clone();
            patches.push(crate::reverse_parser::PropertyPatch {
                widget_id: target.id.clone(),
                property_name: "children".to_string(),
                old_value: None,
                new_value: format!("{} children", parsed.children.len()),
            });
        } else {
            let min_len = target.children.len().min(parsed.children.len());
            for i in 0..min_len {
                Self::reconcile_dioxus_node(&mut target.children[i], &parsed.children[i], patches);
            }
            if parsed.children.len() > target.children.len() {
                for new_child in parsed.children.iter().skip(target.children.len()).cloned() {
                    patches.push(crate::reverse_parser::PropertyPatch {
                        widget_id: new_child.id.clone(),
                        property_name: "created".to_string(),
                        old_value: None,
                        new_value: format!("{:?}", new_child.widget_type),
                    });
                    target.children.push(new_child);
                }
            }
        }
    }
}
pub fn extract_rsx_body(source: &str) -> &str {
    if let Some((brace_start, brace_end)) = find_rsx_brace_range(source) {
        return &source[brace_start + 1..brace_end];
    }
    source
}

#[derive(Debug, Clone)]
struct RsxSpanElement {
    #[allow(dead_code)]
    tag: String,
    body_close_pos: usize,
    attr_value_spans: std::collections::BTreeMap<String, std::ops::Range<usize>>,
    text_literal_span: Option<std::ops::Range<usize>>,
    children: Vec<RsxSpanElement>,
}

fn is_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn is_cfg_test_attr(attrs: &[syn::Attribute]) -> bool {
    for attr in attrs {
        if attr.path().is_ident("cfg") {
            let mut found_test = false;
            let _ = attr.parse_nested_meta(|meta| {
                if meta.path.is_ident("test") {
                    found_test = true;
                }
                Ok(())
            });
            if found_test {
                return true;
            }
        }
    }
    false
}

fn skip_rust_non_code(bytes: &[u8], pos: usize, end: usize) -> Option<usize> {
    if pos >= end {
        return None;
    }
    let b = bytes[pos];
    if b == b'/' && pos + 1 < end && bytes[pos + 1] == b'/' {
        let mut i = pos + 2;
        while i < end && bytes[i] != b'\n' {
            i += 1;
        }
        return Some(i);
    }
    if b == b'/' && pos + 1 < end && bytes[pos + 1] == b'*' {
        let mut i = pos + 2;
        let mut depth = 1usize;
        while i + 1 < end && depth > 0 {
            if bytes[i] == b'/' && bytes[i + 1] == b'*' {
                depth += 1;
                i += 2;
            } else if bytes[i] == b'*' && bytes[i + 1] == b'/' {
                depth -= 1;
                i += 2;
            } else {
                i += 1;
            }
        }
        return Some(if depth == 0 { i } else { end });
    }
    if b == b'r' || (b == b'b' && pos + 1 < end && bytes[pos + 1] == b'r') {
        let preceded_by_ident = pos > 0 && is_ident_byte(bytes[pos - 1]);
        if !preceded_by_ident {
            let mut i = if b == b'b' { pos + 2 } else { pos + 1 };
            let mut hashes = 0usize;
            while i < end && bytes[i] == b'#' {
                hashes += 1;
                i += 1;
            }
            if i < end && bytes[i] == b'"' {
                i += 1;
                while i < end {
                    if bytes[i] == b'"' {
                        let mut matched = 0usize;
                        let mut j = i + 1;
                        while j < end && matched < hashes && bytes[j] == b'#' {
                            matched += 1;
                            j += 1;
                        }
                        if matched == hashes {
                            return Some(j);
                        }
                    }
                    i += 1;
                }
                return Some(end);
            }
        }
    }
    if b == b'b' && pos + 1 < end && bytes[pos + 1] == b'"' {
        let preceded_by_ident = pos > 0 && is_ident_byte(bytes[pos - 1]);
        if !preceded_by_ident {
            let mut i = pos + 2;
            while i < end {
                if bytes[i] == b'\\' {
                    i = (i + 2).min(end);
                    continue;
                }
                if bytes[i] == b'"' {
                    return Some(i + 1);
                }
                i += 1;
            }
            return Some(end);
        }
    }
    if b == b'"' {
        let mut i = pos + 1;
        while i < end {
            if bytes[i] == b'\\' {
                i = (i + 2).min(end);
                continue;
            }
            if bytes[i] == b'"' {
                return Some(i + 1);
            }
            i += 1;
        }
        return Some(end);
    }
    if b == b'\'' || (b == b'b' && pos + 1 < end && bytes[pos + 1] == b'\'') {
        let is_byte_char = b == b'b';
        if is_byte_char && pos > 0 && is_ident_byte(bytes[pos - 1]) {
            return None;
        }
        let start = if is_byte_char { pos + 1 } else { pos };
        if start + 2 < end && bytes[start + 1] == b'\\' {
            let mut i = start + 2;
            while i < end && i < start + 10 {
                if bytes[i] == b'\'' {
                    return Some(i + 1);
                }
                i += 1;
            }
        } else if start + 2 < end && bytes[start + 1] != b'\'' {
            if bytes[start + 2] == b'\'' {
                return Some(start + 3);
            }
            if let Ok(tail) = std::str::from_utf8(&bytes[start + 1..end]) {
                if let Some(ch) = tail.chars().next() {
                    let next_idx = start + 1 + ch.len_utf8();
                    if next_idx < end && bytes[next_idx] == b'\'' {
                        return Some(next_idx + 1);
                    }
                }
            }
        }
    }
    None
}

fn find_rsx_brace_range_from(source: &str, start_offset: usize) -> Option<(usize, usize)> {
    let bytes = source.as_bytes();
    let end = bytes.len();
    let mut i = start_offset;
    while i < end {
        if let Some(next_pos) = skip_rust_non_code(bytes, i, end) {
            i = next_pos;
            continue;
        }
        let preceded_by_ident = i > 0 && is_ident_byte(bytes[i - 1]);
        if !preceded_by_ident && source[i..].starts_with("rsx!") {
            let mut j = i + 4;
            while j < end {
                if bytes[j].is_ascii_whitespace() {
                    j += 1;
                    continue;
                }
                if let Some(next_pos) = skip_rust_non_code(bytes, j, end) {
                    j = next_pos;
                    continue;
                }
                break;
            }
            if j < end && bytes[j] == b'{' {
                let brace_start = j;
                let mut depth = 1usize;
                let mut k = brace_start + 1;
                while k < end {
                    if let Some(next_pos) = skip_rust_non_code(bytes, k, end) {
                        k = next_pos;
                        continue;
                    }
                    if bytes[k] == b'{' {
                        depth += 1;
                    } else if bytes[k] == b'}' {
                        depth -= 1;
                        if depth == 0 {
                            return Some((brace_start, k));
                        }
                    }
                    k += 1;
                }
            }
        }
        i += 1;
    }
    None
}

fn find_fn_offset_lexically(source: &str, fn_name: &str) -> Option<usize> {
    let bytes = source.as_bytes();
    let end = bytes.len();
    let needle = format!("fn {}", fn_name);
    let mut i = 0usize;
    while i < end {
        if let Some(next_pos) = skip_rust_non_code(bytes, i, end) {
            i = next_pos;
            continue;
        }
        let preceded_by_ident = i > 0 && is_ident_byte(bytes[i - 1]);
        if !preceded_by_ident && source[i..].starts_with(&needle) {
            let after = i + needle.len();
            if after >= end || !is_ident_byte(bytes[after]) {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

fn find_rsx_brace_range(source: &str) -> Option<(usize, usize)> {
    if let Ok(file) = syn::parse_str::<File>(source) {
        let span_map = crate::patcher::SourceSpanMap::new(source);
        for preferred in ["AppUi", "App"] {
            for item in &file.items {
                if let syn::Item::Fn(item_fn) = item {
                    if is_cfg_test_attr(&item_fn.attrs) {
                        continue;
                    }
                    if item_fn.sig.ident == preferred {
                        use syn::spanned::Spanned;
                        if let Some(range) = span_map.span_to_byte_range(item_fn.block.span()) {
                            if let Some(found) = find_rsx_brace_range_from(source, range.start) {
                                if found.1 < range.end {
                                    return Some(found);
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    for needle in ["AppUi", "App"] {
        if let Some(pos) = find_fn_offset_lexically(source, needle) {
            if let Some(found) = find_rsx_brace_range_from(source, pos) {
                return Some(found);
            }
        }
    }
    find_rsx_brace_range_from(source, 0)
}

fn find_rsx_property_span(
    elements: &[RsxSpanElement],
    source: &str,
    property_name: &str,
    hint_text: Option<&str>,
) -> Option<std::ops::Range<usize>> {
    for elem in elements {
        if property_name == "text" {
            if let Some(ref span) = elem.text_literal_span {
                if let Some(hint) = hint_text {
                    let raw = &source[span.clone()];
                    let decoded = serde_json::from_str::<String>(raw)
                        .unwrap_or_else(|_| raw.trim_matches('"').to_string());
                    if decoded == hint {
                        return Some(span.clone());
                    }
                } else {
                    return Some(span.clone());
                }
            }
        } else if let Some(span) = elem.attr_value_spans.get(property_name) {
            return Some(span.clone());
        }
        if let Some(found) =
            find_rsx_property_span(&elem.children, source, property_name, hint_text)
        {
            return Some(found);
        }
    }
    None
}

struct RsxSpanScanner<'a> {
    source: &'a str,
    bytes: &'a [u8],
    pos: usize,
    end: usize,
}

impl<'a> RsxSpanScanner<'a> {
    fn new(source: &'a str, start: usize, end: usize) -> Self {
        Self {
            source,
            bytes: source.as_bytes(),
            pos: start,
            end,
        }
    }

    fn skip_ws_and_comments(&mut self) {
        while self.pos < self.end {
            let b = self.bytes[self.pos];
            if b.is_ascii_whitespace() || b == b',' {
                self.pos += 1;
            } else if b == b'/' && self.pos + 1 < self.end && self.bytes[self.pos + 1] == b'/' {
                while self.pos < self.end && self.bytes[self.pos] != b'\n' {
                    self.pos += 1;
                }
            } else if b == b'/' && self.pos + 1 < self.end && self.bytes[self.pos + 1] == b'*' {
                if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                    self.pos = next_pos;
                } else {
                    break;
                }
            } else {
                break;
            }
        }
    }

    fn read_ident(&mut self) -> &'a str {
        let start = self.pos;
        while self.pos < self.end {
            let b = self.bytes[self.pos];
            if b.is_ascii_alphanumeric() || b == b'_' || b == b'#' || b == b'-' {
                self.pos += 1;
            } else {
                break;
            }
        }
        &self.source[start..self.pos]
    }

    fn read_string_literal(&mut self) -> Option<std::ops::Range<usize>> {
        if self.pos >= self.end || self.bytes[self.pos] != b'"' {
            return None;
        }
        let start = self.pos;
        let next_pos = skip_rust_non_code(self.bytes, self.pos, self.end)?;
        self.pos = next_pos;
        Some(start..self.pos)
    }

    fn skip_balanced_block(&mut self) {
        if self.pos >= self.end || self.bytes[self.pos] != b'{' {
            return;
        }
        self.pos += 1;
        let mut depth = 1usize;
        while self.pos < self.end && depth > 0 {
            if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                self.pos = next_pos;
                continue;
            }
            let b = self.bytes[self.pos];
            if b == b'{' {
                depth += 1;
            } else if b == b'}' {
                depth -= 1;
            }
            self.pos += 1;
        }
    }

    fn parse_elements(&mut self) -> Vec<RsxSpanElement> {
        let mut elements = Vec::new();
        while self.pos < self.end {
            self.skip_ws_and_comments();
            if self.pos >= self.end || self.bytes[self.pos] == b'}' {
                break;
            }
            if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                self.pos = next_pos;
                continue;
            }
            let ident_start = self.pos;
            let ident = self.read_ident();
            if ident.is_empty() {
                self.pos += 1;
                continue;
            }
            if matches!(ident, "if" | "else" | "match" | "for" | "while" | "let") {
                while self.pos < self.end
                    && self.bytes[self.pos] != b'{'
                    && self.bytes[self.pos] != b';'
                {
                    if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                        self.pos = next_pos;
                    } else {
                        self.pos += 1;
                    }
                }
                if self.pos < self.end && self.bytes[self.pos] == b'{' {
                    self.skip_balanced_block();
                } else if self.pos < self.end {
                    self.pos += 1;
                }
                continue;
            }
            self.skip_ws_and_comments();
            if self.pos < self.end && self.bytes[self.pos] == b'{' {
                if let Some(elem) = self.parse_element_body(ident.to_string()) {
                    elements.push(elem);
                }
            } else {
                self.pos = ident_start + ident.len();
                if self.pos < self.end {
                    if self.bytes[self.pos] == b'{' {
                        self.skip_balanced_block();
                    } else {
                        self.pos += 1;
                    }
                }
            }
        }
        elements
    }

    fn parse_element_body(&mut self, tag: String) -> Option<RsxSpanElement> {
        if self.pos >= self.end || self.bytes[self.pos] != b'{' {
            return None;
        }
        self.pos += 1;

        let mut attr_value_spans = std::collections::BTreeMap::new();
        let mut text_literal_span = None;
        let mut children = Vec::new();
        let mut body_close_pos = self.pos;

        while self.pos < self.end {
            self.skip_ws_and_comments();
            if self.pos >= self.end {
                break;
            }
            if self.bytes[self.pos] == b'}' {
                body_close_pos = self.pos;
                self.pos += 1;
                break;
            }
            if self.bytes[self.pos] == b'"' {
                let lit_span = self.read_string_literal();
                if text_literal_span.is_none() {
                    text_literal_span = lit_span;
                }
                continue;
            }
            if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                self.pos = next_pos;
                continue;
            }

            let ident = self.read_ident();
            if ident.is_empty() {
                self.pos += 1;
                continue;
            }

            if matches!(ident, "if" | "else" | "match" | "for" | "while" | "let") {
                while self.pos < self.end
                    && self.bytes[self.pos] != b'{'
                    && self.bytes[self.pos] != b';'
                {
                    if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                        self.pos = next_pos;
                    } else {
                        self.pos += 1;
                    }
                }
                if self.pos < self.end && self.bytes[self.pos] == b'{' {
                    self.skip_balanced_block();
                } else if self.pos < self.end {
                    self.pos += 1;
                }
                continue;
            }

            self.skip_ws_and_comments();
            if self.pos < self.end && self.bytes[self.pos] == b':' {
                self.pos += 1;
                self.skip_ws_and_comments();
                if self.pos < self.end && self.bytes[self.pos] == b'"' {
                    if let Some(val_span) = self.read_string_literal() {
                        attr_value_spans.insert(ident.to_string(), val_span);
                    }
                } else if self.pos < self.end && self.bytes[self.pos] == b'{' {
                    self.skip_balanced_block();
                } else {
                    while self.pos < self.end
                        && self.bytes[self.pos] != b','
                        && self.bytes[self.pos] != b'}'
                    {
                        if let Some(next_pos) = skip_rust_non_code(self.bytes, self.pos, self.end) {
                            self.pos = next_pos;
                        } else {
                            self.pos += 1;
                        }
                    }
                }
            } else if self.pos < self.end && self.bytes[self.pos] == b'{' {
                if let Some(child) = self.parse_element_body(ident.to_string()) {
                    children.push(child);
                }
            }
        }

        Some(RsxSpanElement {
            tag,
            body_close_pos,
            attr_value_spans,
            text_literal_span,
            children,
        })
    }
}
fn extract_literal_string(s: &str) -> Option<String> {
    if let Some(start) = s.find('"') {
        let rest = &s[start + 1..];
        if let Some(end) = rest.rfind('"') {
            return Some(rest[..end].to_string());
        }
    }
    None
}
fn body_node_to_widget_node(
    node: &dioxus_rsx::BodyNode,
    counter: &mut usize,
) -> Option<WidgetNode> {
    match node {
        dioxus_rsx::BodyNode::Element(el) => {
            let tag = el.name.to_string();
            let mut properties = rux_ast::widget::WidgetProperties::default();
            let bindings = rux_ast::widget::WidgetBindings::default();
            let mut events = rux_ast::widget::WidgetEvents::default();
            let mut text_content: Option<String> = None;
            let mut child_widgets = Vec::new();
            let mut style_attr: Option<String> = None;
            let mut type_attr: Option<String> = None;
            for attr in &el.attributes {
                if let dioxus_rsx::AttributeType::Named(named) = attr {
                    let attr_name_tokens = &named.attr.name;
                    let attr_val_tokens = &named.attr.value;
                    let attr_name = quote::quote!(#attr_name_tokens).to_string();
                    let val_raw = quote::quote!(#attr_val_tokens).to_string();
                    let val_str = extract_literal_string(&val_raw).unwrap_or(val_raw);
                    match attr_name.as_str() {
                        "style" => {
                            style_attr = Some(val_str.clone());
                            properties
                                .custom_properties
                                .insert("style".to_string(), serde_json::Value::String(val_str));
                        }
                        "type" | "r#type" => {
                            type_attr = Some(val_str);
                        }
                        "src" => {
                            properties.image_path =
                                Some(rux_ast::asset::normalize_image_path(&val_str));
                        }
                        "value" => {
                            properties.text = Some(rux_ast::widget::PropertyValue::Static(val_str));
                        }
                        "checked" => {
                            properties.checked = Some(val_str == "true");
                        }
                        "min" => {
                            properties.min_value = val_str.parse::<f64>().ok();
                        }
                        "max" => {
                            properties.max_value = val_str.parse::<f64>().ok();
                        }
                        "onclick" => {
                            events.on_click = Some(rux_ast::widget::EventHandler {
                                handler_name: "on_click".to_string(),
                                message: None,
                                navigate_to: None,
                            });
                        }
                        _ => {}
                    }
                }
            }
            for child in &el.children {
                match child {
                    dioxus_rsx::BodyNode::Text(ifmt) => {
                        let t = ifmt.source.as_ref().map(|s| s.value()).unwrap_or_else(|| {
                            let s = quote::quote!(#ifmt).to_string();
                            extract_literal_string(&s).unwrap_or(s)
                        });
                        text_content = Some(t);
                    }
                    dioxus_rsx::BodyNode::RawExpr(expr) => {
                        let s = quote::quote!(#expr).to_string();
                        if let Some(lit) = extract_literal_string(&s) {
                            text_content = Some(lit);
                        } else {
                            properties.text = Some(rux_ast::widget::PropertyValue::Binding(s));
                        }
                    }
                    other => {
                        if let Some(child_node) = body_node_to_widget_node(other, counter) {
                            child_widgets.push(child_node);
                        }
                    }
                }
            }
            if let Some(txt) = text_content {
                properties.text = Some(rux_ast::widget::PropertyValue::Static(txt));
            }
            *counter += 1;
            let node_id = format!("{}_{}", tag.to_lowercase(), counter);
            let widget_type = match tag.as_str() {
                "div" => {
                    if let Some(ref st) = style_attr {
                        if st.contains("flex-direction: row") {
                            rux_ast::widget::WidgetType::HBox
                        } else if st.contains("overflow-y: auto") {
                            rux_ast::widget::WidgetType::ScrollPane
                        } else if st.contains("display: grid") {
                            rux_ast::widget::WidgetType::Grid
                        } else {
                            rux_ast::widget::WidgetType::VBox
                        }
                    } else {
                        rux_ast::widget::WidgetType::VBox
                    }
                }
                "button" => rux_ast::widget::WidgetType::Button,
                "span" | "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "label" => {
                    rux_ast::widget::WidgetType::Label
                }
                "input" => match type_attr.as_deref() {
                    Some("checkbox") => rux_ast::widget::WidgetType::Checkbox,
                    Some("radio") => rux_ast::widget::WidgetType::RadioButton,
                    Some("range") => rux_ast::widget::WidgetType::Slider,
                    _ => rux_ast::widget::WidgetType::TextInput,
                },
                "progress" => rux_ast::widget::WidgetType::ProgressBar,
                "select" => rux_ast::widget::WidgetType::ComboBox,
                "table" => rux_ast::widget::WidgetType::DataGrid,
                "ul" => rux_ast::widget::WidgetType::TreeView,
                "canvas" => rux_ast::widget::WidgetType::Viewport3D,
                "img" => rux_ast::widget::WidgetType::Image,
                other => {
                    properties.custom_type = Some(other.to_string());
                    rux_ast::widget::WidgetType::GenericWidget
                }
            };
            Some(WidgetNode {
                id: node_id,
                widget_type,
                slot: None,
                properties,
                layout: None,
                events,
                bindings,
                animations: Vec::new(),
                children: child_widgets,
                branches: Vec::new(),
                active_branch: None,
            })
        }
        _ => None,
    }
}
