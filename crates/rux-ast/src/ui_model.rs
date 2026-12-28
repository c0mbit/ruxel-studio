use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::asset::AssetRegistry;
use crate::document::{ComponentDefinition, I18nConfig, RuxDocument};
use crate::layout::{ContainerLayout, Size, WidgetLayout};
use crate::metadata::ProjectMetadata;
use crate::theme::{
    BorderRadii, ColorPalette, ColorPalettes, ColorScheme, ShadowToken, SpacingScale, ThemeConfig,
    TypeScale,
};
use crate::widget::{
    AnimationDefinition, ConditionalBranch, WidgetBindings, WidgetEvents, WidgetNode,
    WidgetProperties, WidgetType,
};
use crate::window::WindowConfig;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiLayoutMetrics {
    pub gap: f64,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub padding: Option<[f64; 4]>,
    pub fill_width: bool,
    pub fill_height: bool,
}

impl UiLayoutMetrics {
    pub fn from_node(node: &WidgetNode) -> Self {
        let mut gap = 8.0;
        let mut width = None;
        let mut height = None;
        let mut padding = None;

        if let Some(ref layout) = node.layout {
            if let Some(ContainerLayout::Flex(ref flex)) = layout.container {
                gap = flex.gap;
            }
            if let Size::Fixed(w) = layout.dimensions.width {
                width = Some(w);
            }
            if let Size::Fixed(h) = layout.dimensions.height {
                height = Some(h);
            }
            let p = &layout.spacing.padding;
            if p.top > 0.0 || p.right > 0.0 || p.bottom > 0.0 || p.left > 0.0 {
                padding = Some([p.top, p.right, p.bottom, p.left]);
            }
        }

        if let Some(spacing) = node.properties.spacing {
            gap = spacing;
        }
        if padding.is_none() {
            if let Some(p) = node.properties.padding {
                if p > 0.0 {
                    padding = Some([p, p, p, p]);
                }
            }
        }

        let fill_width = node.properties.fill_width.unwrap_or(false)
            || matches!(
                node.layout.as_ref().map(|l| &l.dimensions.width),
                Some(Size::Fill { .. })
            );
        let fill_height = node.properties.fill_height.unwrap_or(false)
            || matches!(
                node.layout.as_ref().map(|l| &l.dimensions.height),
                Some(Size::Fill { .. })
            );

        Self {
            gap,
            width,
            height,
            padding,
            fill_width,
            fill_height,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiDesignTokens {
    pub active_scheme: ColorScheme,
    pub light: ColorPalette,
    pub dark: ColorPalette,
    pub typography: TypeScale,
    pub border_radii: BorderRadii,
    pub spacing: SpacingScale,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shadows: Vec<ShadowToken>,
}

impl UiDesignTokens {
    pub fn from_theme(theme: &ThemeConfig) -> Self {
        Self {
            active_scheme: theme.active_scheme.clone(),
            light: theme.color_palettes.light.clone(),
            dark: theme.color_palettes.dark.clone(),
            typography: theme.typography.clone(),
            border_radii: theme.border_radii.clone(),
            spacing: theme.spacing.clone(),
            shadows: theme.shadows.clone(),
        }
    }

    pub fn to_theme(&self) -> ThemeConfig {
        ThemeConfig {
            active_scheme: self.active_scheme.clone(),
            color_palettes: ColorPalettes {
                light: self.light.clone(),
                dark: self.dark.clone(),
            },
            typography: self.typography.clone(),
            border_radii: self.border_radii.clone(),
            shadows: self.shadows.clone(),
            spacing: self.spacing.clone(),
        }
    }

    pub fn active_palette(&self) -> &ColorPalette {
        if matches!(self.active_scheme, ColorScheme::Light) {
            &self.light
        } else {
            &self.dark
        }
    }

    pub fn resolve_color(&self, raw: &str) -> String {
        let trimmed = raw.trim();
        let palette = self.active_palette();
        if let Some(token) = trimmed.strip_prefix("theme:") {
            let key = token.trim();
            let hex = match key {
                "primary" => &palette.primary,
                "on_primary" => &palette.on_primary,
                "primary_container" => &palette.primary_container,
                "on_primary_container" => &palette.on_primary_container,
                "secondary" => &palette.secondary,
                "on_secondary" => &palette.on_secondary,
                "secondary_container" => &palette.secondary_container,
                "on_secondary_container" => &palette.on_secondary_container,
                "tertiary" => &palette.tertiary,
                "on_tertiary" => &palette.on_tertiary,
                "background" => &palette.background,
                "on_background" | "text" => &palette.on_background,
                "surface" => &palette.surface,
                "on_surface" => &palette.on_surface,
                "surface_variant" => &palette.surface_variant,
                "on_surface_variant" | "text_muted" | "muted" => &palette.on_surface_variant,
                "outline" | "border" => &palette.outline,
                "outline_variant" => &palette.outline_variant,
                "error" => &palette.error,
                "on_error" => &palette.on_error,
                _ => &palette.on_background,
            };
            return hex.clone();
        }
        trimmed.to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiStateSlot {
    pub name: String,
    pub value_kind: String,
    pub source_widget_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiRouteTransition {
    pub source_widget_id: String,
    pub event_kind: String,
    pub target_screen: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiPrefabDefinition {
    pub name: String,
    pub root: UiNode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiNode {
    pub id: String,
    pub widget_type: WidgetType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
    pub properties: WidgetProperties,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<WidgetLayout>,
    pub metrics: UiLayoutMetrics,
    #[serde(default)]
    pub events: WidgetEvents,
    #[serde(default)]
    pub bindings: WidgetBindings,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub animations: Vec<AnimationDefinition>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<UiNode>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub branches: Vec<UiBranch>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_branch: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiBranch {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition_expr: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<UiNode>,
}

const MAX_UI_TREE_DEPTH: usize = 64;

impl UiNode {
    pub fn from_widget_node(node: &WidgetNode) -> Self {
        Self::from_widget_node_depth(node, 0)
    }

    fn from_widget_node_depth(node: &WidgetNode, depth: usize) -> Self {
        let recurse = depth < MAX_UI_TREE_DEPTH;
        Self {
            id: node.id.clone(),
            widget_type: node.widget_type.clone(),
            slot: node.slot.clone(),
            properties: node.properties.clone(),
            layout: node.layout.clone(),
            metrics: UiLayoutMetrics::from_node(node),
            events: node.events.clone(),
            bindings: node.bindings.clone(),
            animations: node.animations.clone(),
            children: if recurse {
                node.children
                    .iter()
                    .map(|c| Self::from_widget_node_depth(c, depth + 1))
                    .collect()
            } else {
                Vec::new()
            },
            branches: if recurse {
                node.branches
                    .iter()
                    .map(|b| UiBranch {
                        id: b.id.clone(),
                        label: b.label.clone(),
                        condition_expr: b.condition_expr.clone(),
                        children: b
                            .children
                            .iter()
                            .map(|c| Self::from_widget_node_depth(c, depth + 1))
                            .collect(),
                    })
                    .collect()
            } else {
                Vec::new()
            },
            active_branch: node.active_branch.clone(),
        }
    }

    pub fn to_widget_node(&self) -> WidgetNode {
        self.to_widget_node_depth(0)
    }

    fn to_widget_node_depth(&self, depth: usize) -> WidgetNode {
        let recurse = depth < MAX_UI_TREE_DEPTH;
        WidgetNode {
            id: self.id.clone(),
            widget_type: self.widget_type.clone(),
            slot: self.slot.clone(),
            properties: self.properties.clone(),
            layout: self.layout.clone(),
            events: self.events.clone(),
            bindings: self.bindings.clone(),
            animations: self.animations.clone(),
            children: if recurse {
                self.children
                    .iter()
                    .map(|c| c.to_widget_node_depth(depth + 1))
                    .collect()
            } else {
                Vec::new()
            },
            branches: if recurse {
                self.branches
                    .iter()
                    .map(|b| ConditionalBranch {
                        id: b.id.clone(),
                        label: b.label.clone(),
                        condition_expr: b.condition_expr.clone(),
                        children: b
                            .children
                            .iter()
                            .map(|c| c.to_widget_node_depth(depth + 1))
                            .collect(),
                    })
                    .collect()
            } else {
                Vec::new()
            },
            active_branch: self.active_branch.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UiModel {
    pub app_name: String,
    pub schema_version: String,
    pub metadata: ProjectMetadata,
    pub window: WindowConfig,
    pub tokens: UiDesignTokens,
    pub root: UiNode,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub prefabs: BTreeMap<String, UiPrefabDefinition>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub state_slots: Vec<UiStateSlot>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub routes: Vec<UiRouteTransition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub i18n: Option<I18nConfig>,
    pub assets: AssetRegistry,
}

impl UiModel {
    pub fn from_document(doc: &RuxDocument) -> Self {
        let root = UiNode::from_widget_node(&doc.root);
        let tokens = UiDesignTokens::from_theme(&doc.theme);
        let mut prefabs = BTreeMap::new();
        for (name, def) in &doc.components {
            prefabs.insert(
                name.clone(),
                UiPrefabDefinition {
                    name: def.name.clone(),
                    root: UiNode::from_widget_node(&def.root),
                    file_path: def.file_path.clone(),
                },
            );
        }

        let mut state_slots = Vec::new();
        let mut routes = Vec::new();
        collect_metadata_recursive(&doc.root, &mut state_slots, &mut routes, 0);

        Self {
            app_name: doc.metadata.app_name.clone(),
            schema_version: doc
                .schema_version
                .clone()
                .unwrap_or_else(|| doc.metadata.schema_version.clone()),
            metadata: doc.metadata.clone(),
            window: doc.window.clone(),
            tokens,
            root,
            prefabs,
            state_slots,
            routes,
            i18n: doc.i18n.clone(),
            assets: doc.assets.clone(),
        }
    }

    pub fn resolve_node_metrics(node: &WidgetNode) -> UiLayoutMetrics {
        UiLayoutMetrics::from_node(node)
    }

    pub fn active_palette(&self) -> &ColorPalette {
        self.tokens.active_palette()
    }

    pub fn to_document(&self, base: &RuxDocument) -> RuxDocument {
        let mut components = BTreeMap::new();
        for (name, prefab) in &self.prefabs {
            components.insert(
                name.clone(),
                ComponentDefinition {
                    name: prefab.name.clone(),
                    root: prefab.root.to_widget_node(),
                    file_path: prefab.file_path.clone(),
                    description: None,
                    props: Vec::new(),
                },
            );
        }

        RuxDocument {
            schema_ref: base.schema_ref.clone(),
            schema_version: base
                .schema_version
                .clone()
                .or_else(|| Some(self.schema_version.clone())),
            version: base.version.clone(),
            metadata: self.metadata.clone(),
            window: self.window.clone(),
            assets: self.assets.clone(),
            i18n: self.i18n.clone(),
            theme: self.tokens.to_theme(),
            root: self.root.to_widget_node(),
            components,
            annotations: base.annotations.clone(),
            screens: base.screens.clone(),
            active_screen: base.active_screen.clone(),
        }
    }

    pub fn node_count(&self) -> usize {
        count_ui_nodes(&self.root, 0)
    }
}

fn count_ui_nodes(node: &UiNode, depth: usize) -> usize {
    if depth >= MAX_UI_TREE_DEPTH {
        return 1;
    }
    let direct: usize = node
        .children
        .iter()
        .map(|c| count_ui_nodes(c, depth + 1))
        .sum();
    let branched: usize = node
        .branches
        .iter()
        .flat_map(|b| b.children.iter())
        .map(|c| count_ui_nodes(c, depth + 1))
        .sum();
    1 + direct + branched
}

fn collect_metadata_recursive(
    node: &WidgetNode,
    state_slots: &mut Vec<UiStateSlot>,
    routes: &mut Vec<UiRouteTransition>,
    depth: usize,
) {
    if depth > MAX_UI_TREE_DEPTH {
        return;
    }
    if let Some(ref binding) = node.bindings.value {
        let value_kind = match node.widget_type {
            WidgetType::Checkbox | WidgetType::RadioButton => "bool",
            WidgetType::Slider | WidgetType::ProgressBar => "f64",
            WidgetType::ComboBox => "option_string",
            WidgetType::TableView | WidgetType::TreeView => "vec_string",
            _ => "string",
        };
        state_slots.push(UiStateSlot {
            name: binding.clone(),
            value_kind: value_kind.to_string(),
            source_widget_id: node.id.clone(),
        });
    }

    if let Some(ref target) = node.events.navigate {
        routes.push(UiRouteTransition {
            source_widget_id: node.id.clone(),
            event_kind: "navigate".to_string(),
            target_screen: target.clone(),
        });
    }

    let event_pairs = [
        ("on_click", &node.events.on_click),
        ("on_change", &node.events.on_change),
        ("on_hover", &node.events.on_hover),
        ("on_submit", &node.events.on_submit),
        ("on_focus", &node.events.on_focus),
    ];
    for (kind, handler_opt) in event_pairs {
        if let Some(handler) = handler_opt {
            if let Some(ref target) = handler.navigate_to {
                routes.push(UiRouteTransition {
                    source_widget_id: node.id.clone(),
                    event_kind: kind.to_string(),
                    target_screen: target.clone(),
                });
            }
        }
    }

    for child in &node.children {
        collect_metadata_recursive(child, state_slots, routes, depth + 1);
    }
    for branch in &node.branches {
        for child in &branch.children {
            collect_metadata_recursive(child, state_slots, routes, depth + 1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::{Dimensions, FlexContainer, Spacing};
    use crate::widget::EventHandler;

    #[test]
    fn ui_model_roundtrip_preserves_structure_and_metrics() {
        let mut doc = RuxDocument::default();
        doc.metadata.app_name = "ModelTestApp".to_string();
        doc.root = WidgetNode {
            id: "root".to_string(),
            widget_type: WidgetType::VBox,
            layout: Some(WidgetLayout {
                dimensions: Dimensions {
                    width: Size::Fixed(640.0),
                    height: Size::Fixed(480.0),
                    ..Default::default()
                },
                spacing: Spacing {
                    padding: crate::layout::RectOffsets {
                        top: 12.0,
                        right: 16.0,
                        bottom: 12.0,
                        left: 16.0,
                    },
                    ..Default::default()
                },
                container: Some(ContainerLayout::Flex(FlexContainer {
                    gap: 14.0,
                    ..Default::default()
                })),
                ..Default::default()
            }),
            children: vec![WidgetNode {
                id: "nav_btn".to_string(),
                widget_type: WidgetType::Button,
                events: WidgetEvents {
                    on_click: Some(EventHandler {
                        handler_name: "go_settings".to_string(),
                        message: None,
                        navigate_to: Some("settings".to_string()),
                    }),
                    ..Default::default()
                },
                bindings: WidgetBindings {
                    value: Some("btn_label".to_string()),
                    ..Default::default()
                },
                ..Default::default()
            }],
            ..Default::default()
        };

        let model = UiModel::from_document(&doc);
        assert_eq!(model.app_name, "ModelTestApp");
        assert_eq!(model.node_count(), 2);
        assert_eq!(model.root.metrics.gap, 14.0);
        assert_eq!(model.root.metrics.width, Some(640.0));
        assert_eq!(model.root.metrics.height, Some(480.0));
        assert_eq!(model.root.metrics.padding, Some([12.0, 16.0, 12.0, 16.0]));
        assert_eq!(model.routes.len(), 1);
        assert_eq!(model.routes[0].target_screen, "settings");
        assert_eq!(model.state_slots.len(), 1);
        assert_eq!(model.state_slots[0].name, "btn_label");

        let restored = model.to_document(&doc);
        assert_eq!(restored, doc);
    }

    #[test]
    fn ui_design_tokens_resolves_theme_refs() {
        let doc = RuxDocument::default();
        let tokens = UiDesignTokens::from_theme(&doc.theme);
        assert_eq!(tokens.resolve_color("theme:primary"), tokens.dark.primary);
        assert_eq!(tokens.resolve_color("#123456"), "#123456");
    }
}
