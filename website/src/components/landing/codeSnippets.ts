export type FrameworkId = "iced" | "egui" | "slint" | "dioxus";
export type FileTabId = "view" | "theme" | "animations";

export interface FrameworkMeta {
  id: FrameworkId;
  label: string;
  version: string;
  fullVersion: string;
  viewFilename: string;
  viewLang: "rust" | "slint";
  docsHref: string;
}

export const FRAMEWORK_ORDER: FrameworkId[] = ["iced", "egui", "slint", "dioxus"];

export const FRAMEWORK_META: Record<FrameworkId, FrameworkMeta> = {
  iced: {
    id: "iced",
    label: "Iced",
    version: "0.14",
    fullVersion: "0.14.0",
    viewFilename: "ui_generated.rs",
    viewLang: "rust",
    docsHref: "/ruxel-studio/docs/frameworks/iced/",
  },
  egui: {
    id: "egui",
    label: "egui",
    version: "0.38",
    fullVersion: "0.38.1",
    viewFilename: "ui_generated.rs",
    viewLang: "rust",
    docsHref: "/ruxel-studio/docs/frameworks/egui/",
  },
  slint: {
    id: "slint",
    label: "Slint",
    version: "1.19",
    fullVersion: "1.19.1",
    viewFilename: "ui_generated.slint",
    viewLang: "slint",
    docsHref: "/ruxel-studio/docs/frameworks/slint/",
  },
  dioxus: {
    id: "dioxus",
    label: "Dioxus",
    version: "0.7",
    fullVersion: "0.7.12",
    viewFilename: "ui_generated.rs",
    viewLang: "rust",
    docsHref: "/ruxel-studio/docs/frameworks/dioxus/",
  },
};

const ANIMATIONS_RS = `#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EasingCurve {
    Linear,
    EaseIn,
    EaseOut,
    EaseInOut,
    Spring,
    Bounce,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoopMode {
    Once,
    Loop,
    PingPong,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Keyframe {
    pub time_ms: f32,
    pub value: f32,
    pub easing: EasingCurve,
}

pub fn evaluate_easing(curve: EasingCurve, raw_t: f32, stiffness: f32, damping: f32) -> f32 {
    let t = raw_t.clamp(0.0, 1.0);
    match curve {
        EasingCurve::Linear => t,
        EasingCurve::EaseIn => t * t * t,
        EasingCurve::EaseOut => {
            let inv = 1.0 - t;
            1.0 - inv * inv * inv
        }
        EasingCurve::EaseInOut => {
            if t < 0.5 {
                4.0 * t * t * t
            } else {
                1.0 - (-2.0 * t + 2.0).powi(3) / 2.0
            }
        }
        EasingCurve::Spring => {
            let omega = stiffness.max(10.0).sqrt().max(1.0);
            let zeta = (damping / (2.0 * omega)).clamp(0.15, 2.0);
            let raw = 1.0 - (-zeta * omega * t * 0.45).exp() * (omega * t * 0.45).cos();
            let end_raw = 1.0 - (-zeta * omega * 0.45).exp() * (omega * 0.45).cos();
            if end_raw.abs() > f32::EPSILON { raw / end_raw } else { t }
        }
        EasingCurve::Bounce => {
            let n1 = 7.5625;
            let d1 = 2.75;
            if t < 1.0 / d1 {
                n1 * t * t
            } else if t < 2.0 / d1 {
                let u = t - 1.5 / d1;
                n1 * u * u + 0.75
            } else if t < 2.5 / d1 {
                let u = t - 2.25 / d1;
                n1 * u * u + 0.9375
            } else {
                let u = t - 2.625 / d1;
                n1 * u * u + 0.984375
            }
        }
    }
}

pub const SETTINGS_CARD_ENTER_0_KEYFRAMES: &[Keyframe] = &[
    Keyframe { time_ms: 0.0, value: 0.000, easing: EasingCurve::EaseOut },
    Keyframe { time_ms: 320.0, value: 1.000, easing: EasingCurve::EaseOut },
];

pub fn sample_settings_card_enter_0(elapsed_ms: f32) -> f32 {
    interpolate_keyframes(
        SETTINGS_CARD_ENTER_0_KEYFRAMES,
        elapsed_ms,
        0.0,
        320.0,
        LoopMode::Once,
        180.0,
        12.0,
    )
}`;

const THEME_SHARED_HEADER = `use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ColorPalette {
    pub primary: &'static str,
    pub on_primary: &'static str,
    pub surface: &'static str,
    pub on_surface: &'static str,
    pub outline: &'static str,
    pub background: &'static str,
    pub on_background: &'static str,
    pub error: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShapeRadii {
    pub none: f32,
    pub sm: f32,
    pub md: f32,
    pub lg: f32,
    pub xl: f32,
    pub full: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpacingTokens {
    pub xs: f32,
    pub sm: f32,
    pub md: f32,
    pub lg: f32,
    pub xl: f32,
}

pub const THEME: AppTheme = AppTheme {
    active_scheme: "dark",
    light: ColorPalette {
        primary: "#2563eb",
        on_primary: "#ffffff",
        surface: "#ffffff",
        on_surface: "#171717",
        outline: "#d4d4d8",
        background: "#fafafa",
        on_background: "#171717",
        error: "#dc2626",
    },
    dark: ColorPalette {
        primary: "#3b82f6",
        on_primary: "#0f0f10",
        surface: "#19191b",
        on_surface: "#ededed",
        outline: "#2f2f33",
        background: "#0f0f10",
        on_background: "#ededed",
        error: "#e5484d",
    },
    shape: ShapeRadii { none: 0.0, sm: 4.0, md: 8.0, lg: 12.0, xl: 16.0, full: 999.0 },
    spacing: SpacingTokens { xs: 4.0, sm: 8.0, md: 16.0, lg: 24.0, xl: 32.0 },
};`;

export const CODE_SNIPPETS: Record<FrameworkId, Record<FileTabId, string>> = {
  iced: {
    view: `use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppState {
    pub workspace_name: String,
    pub auto_sync: bool,
}

#[derive(Debug, Clone)]
pub enum UiMessage {
    OnWorkspaceNameChange(String),
    OnAutoSyncToggle(bool),
    OnApplyClick,
}

pub trait UiHandler {
    fn dispatch(&mut self, state: &mut AppState, message: UiMessage);
}

pub fn view<'a>(state: &'a AppState) -> iced::Element<'a, UiMessage> {
    use iced::widget::{button, checkbox, column, text, text_input};

    column![
        text("Workspace settings").into(),
        text_input("Workspace name", &state.workspace_name)
            .on_input(UiMessage::OnWorkspaceNameChange)
            .into(),
        checkbox(state.auto_sync)
            .label("Auto-sync on save")
            .on_toggle(UiMessage::OnAutoSyncToggle)
            .into(),
        button(text("Apply changes"))
            .on_press(UiMessage::OnApplyClick)
            .style(button::primary)
            .into(),
    ]
    .spacing(12.0)
    .into()
}`,
    theme: `${THEME_SHARED_HEADER}

impl AppTheme {
    pub fn active_palette(&self) -> &'static ColorPalette {
        if self.active_scheme == "light" { &THEME.light } else { &THEME.dark }
    }

    pub fn parse_hex_rgb(hex: &str) -> [f32; 3] {
        let clean = hex.trim_start_matches('#');
        if clean.len() >= 6 {
            let r = u8::from_str_radix(&clean[0..2], 16).unwrap_or(0) as f32 / 255.0;
            let g = u8::from_str_radix(&clean[2..4], 16).unwrap_or(0) as f32 / 255.0;
            let b = u8::from_str_radix(&clean[4..6], 16).unwrap_or(0) as f32 / 255.0;
            [r, g, b]
        } else {
            [0.0, 0.0, 0.0]
        }
    }

    pub fn iced_palette_rgb(&self) -> ([f32; 3], [f32; 3], [f32; 3], [f32; 3]) {
        let p = self.active_palette();
        (
            Self::parse_hex_rgb(p.background),
            Self::parse_hex_rgb(p.on_background),
            Self::parse_hex_rgb(p.primary),
            Self::parse_hex_rgb(p.error),
        )
    }
}`,
    animations: ANIMATIONS_RS,
  },
  egui: {
    view: `use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppState {
    pub workspace_name: String,
    pub auto_sync: bool,
}

#[derive(Debug, Clone)]
pub enum UiMessage {
    OnWorkspaceNameChange(String),
    OnAutoSyncToggle(bool),
    OnApplyClick,
}

pub trait UiHandler {
    fn dispatch(&mut self, state: &mut AppState, message: UiMessage);
}

pub fn render_ui<H: UiHandler>(
    ui: &mut egui::Ui,
    state: &mut AppState,
    handler: &mut H,
) {
    ui.vertical(|ui| {
        let _ = ui.label("Workspace settings");
        let input_res = ui.text_edit_singleline(&mut state.workspace_name);
        if input_res.changed() {
            handler.dispatch(
                state,
                UiMessage::OnWorkspaceNameChange(state.workspace_name.clone()),
            );
        }
        let check_res = ui.checkbox(&mut state.auto_sync, "Auto-sync on save");
        if check_res.changed() {
            handler.dispatch(state, UiMessage::OnAutoSyncToggle(state.auto_sync));
        }
        let btn_res = ui.button("Apply changes");
        if btn_res.clicked() {
            handler.dispatch(state, UiMessage::OnApplyClick);
        }
    });
}`,
    theme: `${THEME_SHARED_HEADER}

impl AppTheme {
    pub fn active_palette(&self) -> &'static ColorPalette {
        if self.active_scheme == "light" { &THEME.light } else { &THEME.dark }
    }

    pub fn parse_hex_rgb_u8(hex: &str) -> [u8; 3] {
        let clean = hex.trim_start_matches('#');
        if clean.len() >= 6 {
            let r = u8::from_str_radix(&clean[0..2], 16).unwrap_or(0);
            let g = u8::from_str_radix(&clean[2..4], 16).unwrap_or(0);
            let b = u8::from_str_radix(&clean[4..6], 16).unwrap_or(0);
            [r, g, b]
        } else {
            [0, 0, 0]
        }
    }

    pub fn egui_palette_rgb(&self) -> ([u8; 3], [u8; 3], [u8; 3], [u8; 3]) {
        let p = self.active_palette();
        (
            Self::parse_hex_rgb_u8(p.background),
            Self::parse_hex_rgb_u8(p.surface),
            Self::parse_hex_rgb_u8(p.primary),
            Self::parse_hex_rgb_u8(p.on_background),
        )
    }
}`,
    animations: ANIMATIONS_RS,
  },
  slint: {
    view: `import { Button, CheckBox, LineEdit, VerticalBox } from "std-widgets.slint";

export component MainWindow inherits Window {
    width: 420px;
    height: 280px;
    title: "Workspace settings";

    in-out property <string> workspace_name: "";
    in-out property <bool> auto_sync: false;

    callback on_workspace_name_change(string);
    callback on_auto_sync_toggle(bool);
    callback on_apply_click();

    VerticalBox {
        spacing: 12px;
        Text {
            text: "Workspace settings";
            color: #ededed;
        }
        LineEdit {
            text <=> root.workspace_name;
            edited(val) => { root.on_workspace_name_change(val); }
        }
        CheckBox {
            text: "Auto-sync on save";
            checked <=> root.auto_sync;
            toggled => { root.on_auto_sync_toggle(self.checked); }
        }
        Button {
            text: "Apply changes";
            clicked => { root.on_apply_click(); }
        }
    }
}

export global ThemeTokens {
    out property <color> primary: #3b82f6;
    out property <color> background: #0f0f10;
    out property <color> surface: #19191b;
    out property <color> on-background: #ededed;
    out property <color> outline: #2f2f33;
    out property <length> spacing-md: 16px;
    out property <length> radius-md: 8px;
}`,
    theme: `${THEME_SHARED_HEADER}

impl AppTheme {
    pub fn active_palette(&self) -> &'static ColorPalette {
        if self.active_scheme == "light" { &THEME.light } else { &THEME.dark }
    }

    pub fn slint_palette_tokens(&self) -> [(&'static str, &'static str); 6] {
        let p = self.active_palette();
        [
            ("primary", p.primary),
            ("background", p.background),
            ("surface", p.surface),
            ("on_background", p.on_background),
            ("outline", p.outline),
            ("error", p.error),
        ]
    }
}`,
    animations: ANIMATIONS_RS,
  },
  dioxus: {
    view: `use dioxus::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppState {
    pub workspace_name: String,
    pub auto_sync: bool,
}

#[derive(Debug, Clone)]
pub enum UiMessage {
    OnWorkspaceNameChange(String),
    OnAutoSyncToggle(bool),
    OnApplyClick,
}

pub trait UiHandler {
    fn dispatch(&mut self, state: &mut AppState, message: UiMessage);
}

#[component]
pub fn AppUi<H: UiHandler + Clone + PartialEq + 'static>(
    state: AppState,
    handler: H,
) -> Element {
    rsx! {
        div {
            style: "display: flex; flex-direction: column; gap: 12px;",
            span { "Workspace settings" }
            input {
                r#type: "text",
                value: format!("{}", state.workspace_name),
                oninput: {
                    let mut state = state.clone();
                    let mut handler = handler.clone();
                    move |evt: FormEvent| {
                        handler.dispatch(&mut state, UiMessage::OnWorkspaceNameChange(evt.value()));
                    }
                },
            }
            label {
                input {
                    r#type: "checkbox",
                    checked: state.auto_sync,
                    onchange: {
                        let mut state = state.clone();
                        let mut handler = handler.clone();
                        move |evt: FormEvent| {
                            let is_checked = evt.value() == "true";
                            handler.dispatch(&mut state, UiMessage::OnAutoSyncToggle(is_checked));
                        }
                    },
                },
                "Auto-sync on save"
            }
            button {
                onclick: {
                    let mut state = state.clone();
                    let mut handler = handler.clone();
                    move |_| {
                        handler.dispatch(&mut state, UiMessage::OnApplyClick);
                    }
                },
                "Apply changes"
            }
        }
    }
}`,
    theme: `${THEME_SHARED_HEADER}

impl AppTheme {
    pub fn active_palette(&self) -> &'static ColorPalette {
        if self.active_scheme == "light" { &THEME.light } else { &THEME.dark }
    }

    pub fn to_css_variables(&self) -> String {
        let p = self.active_palette();
        format!(
            ":root {{ --rux-primary: {}; --rux-background: {}; --rux-surface: {}; --rux-text: {}; --rux-border: {}; --rux-spacing-md: {}px; --rux-radius-md: {}px; }}",
            p.primary,
            p.background,
            p.surface,
            p.on_background,
            p.outline,
            self.spacing.md,
            self.shape.md
        )
    }
}`,
    animations: ANIMATIONS_RS,
  },
};
