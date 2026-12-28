use rux_figma::import_figma_design_tokens;

#[test]
fn dtcg_tokens_import_maps_colors_spacing_radii_type_and_shadows() {
    let dtcg = r##"{
        "color": {
            "brand": { "$type": "color", "$value": "#3b82f6" },
            "primary": { "$type": "color", "$value": "{color.brand}" },
            "surface": { "$type": "color", "$value": "#f8fafc" },
            "error": { "$type": "color", "$value": "#ef4444" }
        },
        "spacing": {
            "xs": { "$type": "spacing", "$value": "4px" },
            "md": { "$type": "spacing", "$value": "1rem" },
            "xl": { "$type": "spacing", "$value": 36 }
        },
        "radius": {
            "sm": { "$type": "borderRadius", "$value": "6px" },
            "md": { "$type": "borderRadius", "$value": "12px" }
        },
        "typography": {
            "heading": {
                "$type": "typography",
                "$value": {
                    "fontFamily": "Inter",
                    "fontWeight": "bold",
                    "fontSize": "28px",
                    "lineHeight": 1.25
                }
            }
        },
        "shadow": {
            "card": {
                "$type": "shadow",
                "$value": { "x": 0, "y": 4, "blur": 12, "spread": 0, "color": "#00000022" }
            }
        }
    }"##;

    let result = import_figma_design_tokens(dtcg, None).unwrap();
    assert_eq!(result.theme.color_palettes.light.primary, "#3B82F6");
    assert_eq!(result.theme.color_palettes.dark.primary, "#3B82F6");
    assert_eq!(result.theme.color_palettes.light.surface, "#F8FAFC");
    assert_eq!(result.theme.spacing.xs, 4.0);
    assert_eq!(result.theme.spacing.md, 16.0);
    assert_eq!(result.theme.spacing.xl, 36.0);
    assert_eq!(result.theme.border_radii.sm, 6.0);
    assert_eq!(result.theme.border_radii.md, 12.0);
    assert_eq!(result.theme.typography.headline_large.font_family, "Inter");
    assert_eq!(result.theme.typography.headline_large.font_size, 28.0);
    assert_eq!(result.theme.shadows.len(), 1);
    assert!(result.imported_counts.colors >= 3);
    assert!(result.warnings.is_empty());
}

#[test]
fn tokens_studio_multi_set_respects_light_and_dark_overrides() {
    let tokens = r##"{
        "global": {
            "brand": { "primary": { "type": "color", "value": "#2563EB" } },
            "spacing": { "md": { "type": "spacing", "value": "20px" } }
        },
        "light": {
            "surface": { "type": "color", "value": "#FFFFFF" },
            "background": { "type": "color", "value": "#F4F4F5" }
        },
        "dark": {
            "surface": { "type": "color", "value": "#18181B" },
            "background": { "type": "color", "value": "#09090B" }
        }
    }"##;

    let result = import_figma_design_tokens(tokens, None).unwrap();
    assert_eq!(result.theme.color_palettes.light.primary, "#2563EB");
    assert_eq!(result.theme.color_palettes.dark.primary, "#2563EB");
    assert_eq!(result.theme.color_palettes.light.surface, "#FFFFFF");
    assert_eq!(result.theme.color_palettes.dark.surface, "#18181B");
    assert_eq!(result.theme.spacing.md, 20.0);
}

#[test]
fn circular_alias_emits_warning_without_panicking() {
    let tokens = r##"{
        "color": {
            "a": { "$type": "color", "$value": "{color.b}" },
            "b": { "$type": "color", "$value": "{color.a}" }
        }
    }"##;

    let result = import_figma_design_tokens(tokens, None).unwrap();
    assert!(!result.warnings.is_empty());
    assert!(result.warnings.iter().any(|w| w.contains("Circular")));
}
