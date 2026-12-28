use std::collections::{BTreeMap, HashSet};

use rux_ast::theme::{ColorPalette, ShadowToken, ThemeConfig, TypeStyle};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::FigmaError;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TokenImportCounts {
    pub colors: usize,
    pub typography: usize,
    pub spacing: usize,
    pub border_radii: usize,
    pub shadows: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FigmaTokensImportResult {
    pub theme: ThemeConfig,
    pub imported_counts: TokenImportCounts,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone)]
struct RawToken {
    token_type: Option<String>,
    value: Value,
}

pub fn import_figma_design_tokens(
    tokens_json: &str,
    base_theme: Option<&ThemeConfig>,
) -> Result<FigmaTokensImportResult, FigmaError> {
    let root: Value = serde_json::from_str(tokens_json)
        .map_err(|e| FigmaError::InvalidJson(format!("Invalid design tokens JSON: {}", e)))?;

    let root_obj = root.as_object().ok_or_else(|| {
        FigmaError::InvalidJson("Design tokens root must be a JSON object.".to_string())
    })?;

    let mut theme = base_theme.cloned().unwrap_or_default();
    let mut counts = TokenImportCounts::default();
    let mut warnings = Vec::new();

    let is_tokens_studio_sets = root_obj
        .keys()
        .any(|k| matches!(k.to_ascii_lowercase().as_str(), "global" | "light" | "dark"))
        && root_obj.values().all(Value::is_object);

    if is_tokens_studio_sets {
        let mut global_tokens = BTreeMap::new();
        for (set_name, set_value) in root_obj {
            let lower = set_name.to_ascii_lowercase();
            if lower == "global" || lower == "core" || lower == "base" {
                flatten_tokens(set_value, "", &mut global_tokens);
            }
        }

        let mut light_tokens = global_tokens.clone();
        let mut dark_tokens = global_tokens.clone();

        let mut has_light = false;
        let mut has_dark = false;

        for (set_name, set_value) in root_obj {
            let lower = set_name.to_ascii_lowercase();
            if lower == "light" {
                has_light = true;
                flatten_tokens(set_value, "", &mut light_tokens);
            } else if lower == "dark" {
                has_dark = true;
                flatten_tokens(set_value, "", &mut dark_tokens);
            } else if lower != "global"
                && lower != "core"
                && lower != "base"
                && !set_name.starts_with('$')
            {
                let mut extra = BTreeMap::new();
                flatten_tokens(set_value, "", &mut extra);
                for (k, v) in extra {
                    light_tokens.insert(k.clone(), v.clone());
                    dark_tokens.insert(k, v);
                }
            }
        }

        if has_light || has_dark {
            apply_token_map(
                &global_tokens,
                PaletteTarget::Both,
                &mut theme,
                &mut counts,
                &mut warnings,
            );
            if has_light {
                apply_token_map(
                    &light_tokens,
                    PaletteTarget::Light,
                    &mut theme,
                    &mut counts,
                    &mut warnings,
                );
            }
            if has_dark {
                apply_token_map(
                    &dark_tokens,
                    PaletteTarget::Dark,
                    &mut theme,
                    &mut counts,
                    &mut warnings,
                );
            }
            return Ok(FigmaTokensImportResult {
                theme,
                imported_counts: counts,
                warnings,
            });
        }
    }

    let mut flat_tokens = BTreeMap::new();
    flatten_tokens(&root, "", &mut flat_tokens);
    apply_token_map(
        &flat_tokens,
        PaletteTarget::Both,
        &mut theme,
        &mut counts,
        &mut warnings,
    );

    Ok(FigmaTokensImportResult {
        theme,
        imported_counts: counts,
        warnings,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PaletteTarget {
    Light,
    Dark,
    Both,
}

fn flatten_tokens(value: &Value, prefix: &str, out: &mut BTreeMap<String, RawToken>) {
    flatten_tokens_depth(value, prefix, out, 0);
}

fn flatten_tokens_depth(
    value: &Value,
    prefix: &str,
    out: &mut BTreeMap<String, RawToken>,
    depth: usize,
) {
    if depth >= 64 {
        return;
    }
    let Some(obj) = value.as_object() else {
        return;
    };

    if let Some(raw_val) = obj.get("$value").or_else(|| obj.get("value")) {
        let token_type = obj
            .get("$type")
            .or_else(|| obj.get("type"))
            .and_then(Value::as_str)
            .map(ToString::to_string);
        if !prefix.is_empty() {
            out.insert(
                prefix.to_string(),
                RawToken {
                    token_type,
                    value: raw_val.clone(),
                },
            );
        }
        return;
    }

    let inherited_type = obj.get("$type").and_then(Value::as_str);

    for (key, child) in obj {
        if key.starts_with('$') {
            continue;
        }
        let next_path = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{}.{}", prefix, key)
        };
        if let Some(child_obj) = child.as_object() {
            if let Some(raw_val) = child_obj.get("$value").or_else(|| child_obj.get("value")) {
                let token_type = child_obj
                    .get("$type")
                    .or_else(|| child_obj.get("type"))
                    .and_then(Value::as_str)
                    .or(inherited_type)
                    .map(ToString::to_string);
                out.insert(
                    next_path,
                    RawToken {
                        token_type,
                        value: raw_val.clone(),
                    },
                );
                continue;
            }
        }
        flatten_tokens_depth(child, &next_path, out, depth + 1);
    }
}

fn resolve_alias(
    value: &Value,
    tokens: &BTreeMap<String, RawToken>,
    warnings: &mut Vec<String>,
    origin_key: &str,
) -> Option<Value> {
    let mut current = value.clone();
    let mut visited = HashSet::new();

    for _ in 0..16 {
        let Some(text) = current.as_str() else {
            return Some(current);
        };
        let trimmed = text.trim();
        if !(trimmed.starts_with('{') && trimmed.ends_with('}')) {
            return Some(current);
        }
        let target_key = trimmed[1..trimmed.len() - 1].trim();
        if !visited.insert(target_key.to_string()) {
            warnings.push(format!(
                "Circular token alias detected while resolving '{}': '{}'",
                origin_key, target_key
            ));
            return None;
        }
        let Some(target) = tokens.get(target_key) else {
            warnings.push(format!(
                "Unresolved token alias '{}' referenced by '{}'",
                target_key, origin_key
            ));
            return None;
        };
        current = target.value.clone();
    }

    warnings.push(format!(
        "Maximum alias resolution depth (16) exceeded for token '{}'",
        origin_key
    ));
    None
}

fn apply_token_map(
    tokens: &BTreeMap<String, RawToken>,
    target: PaletteTarget,
    theme: &mut ThemeConfig,
    counts: &mut TokenImportCounts,
    warnings: &mut Vec<String>,
) {
    for (path, raw_token) in tokens {
        let Some(resolved) = resolve_alias(&raw_token.value, tokens, warnings, path) else {
            continue;
        };
        let lower_path = path.to_ascii_lowercase();
        let normalized_leaf = lower_path
            .rsplit('.')
            .next()
            .unwrap_or(&lower_path)
            .replace('-', "_");
        let kind = raw_token
            .token_type
            .as_deref()
            .unwrap_or("")
            .to_ascii_lowercase();

        let scoped_target = if lower_path.starts_with("light.") || lower_path.contains(".light.") {
            PaletteTarget::Light
        } else if lower_path.starts_with("dark.") || lower_path.contains(".dark.") {
            PaletteTarget::Dark
        } else {
            target
        };

        if kind == "color" || is_color_value(&resolved) {
            if let Some(hex) = normalize_color_string(&resolved) {
                if apply_color_token(&normalized_leaf, &lower_path, &hex, scoped_target, theme) {
                    counts.colors += 1;
                }
            }
            continue;
        }

        if kind == "spacing"
            || kind == "dimension"
                && (lower_path.contains("space") || lower_path.contains("spacing"))
            || lower_path.contains("spacing.")
            || lower_path.contains("space.")
        {
            if let Some(px) = parse_dimension_px(&resolved) {
                if apply_spacing_token(&normalized_leaf, px, theme) {
                    counts.spacing += 1;
                }
            }
            continue;
        }

        if kind == "borderradius"
            || kind == "border_radius"
            || lower_path.contains("radii.")
            || lower_path.contains("radius.")
            || lower_path.contains("border_radius")
            || lower_path.contains("borderradius")
        {
            if let Some(px) = parse_dimension_px(&resolved) {
                if apply_radius_token(&normalized_leaf, px, theme) {
                    counts.border_radii += 1;
                }
            }
            continue;
        }

        if kind == "typography" || lower_path.contains("typography.") {
            if let Some(style) = parse_type_style(&resolved, tokens, warnings, path) {
                if apply_typography_token(&normalized_leaf, &lower_path, style, theme) {
                    counts.typography += 1;
                }
            }
            continue;
        }

        if kind == "boxshadow" || kind == "shadow" || lower_path.contains("shadow.") {
            if let Some(shadow) = parse_shadow_token(&normalized_leaf, &resolved) {
                if let Some(existing) = theme.shadows.iter_mut().find(|s| s.name == shadow.name) {
                    *existing = shadow;
                } else {
                    theme.shadows.push(shadow);
                }
                counts.shadows += 1;
            }
            continue;
        }

        if kind == "fontfamilies" || kind == "fontfamily" || lower_path.contains("font.family") {
            if let Some(family) = resolved.as_str() {
                theme.typography.body_medium.font_family = family.to_string();
                theme.typography.body_large.font_family = family.to_string();
                theme.typography.headline_large.font_family = family.to_string();
                counts.typography += 1;
            }
        }
    }
}

fn is_color_value(value: &Value) -> bool {
    let Some(s) = value.as_str() else {
        return false;
    };
    let trimmed = s.trim();
    trimmed.starts_with('#') && matches!(trimmed.len(), 4 | 5 | 7 | 9)
}

fn normalize_color_string(value: &Value) -> Option<String> {
    let s = value.as_str()?.trim();
    if s.starts_with('#') {
        if s.len() == 4 {
            let chars: Vec<char> = s.chars().skip(1).collect();
            return Some(
                format!(
                    "#{}{}{}{}{}{}",
                    chars[0], chars[0], chars[1], chars[1], chars[2], chars[2]
                )
                .to_ascii_uppercase(),
            );
        }
        return Some(s.to_ascii_uppercase());
    }
    None
}

fn parse_dimension_px(value: &Value) -> Option<f64> {
    if let Some(num) = value.as_f64() {
        return Some(num);
    }
    let s = value.as_str()?.trim().to_ascii_lowercase();
    if let Some(stripped) = s.strip_suffix("rem") {
        return stripped.trim().parse::<f64>().ok().map(|v| v * 16.0);
    }
    if let Some(stripped) = s.strip_suffix("px") {
        return stripped.trim().parse::<f64>().ok();
    }
    s.parse::<f64>().ok()
}

fn apply_color_token(
    leaf: &str,
    full_path: &str,
    hex: &str,
    target: PaletteTarget,
    theme: &mut ThemeConfig,
) -> bool {
    let mut updated = false;
    if matches!(target, PaletteTarget::Light | PaletteTarget::Both) {
        updated |= assign_palette_color(&mut theme.color_palettes.light, leaf, full_path, hex);
    }
    if matches!(target, PaletteTarget::Dark | PaletteTarget::Both) {
        updated |= assign_palette_color(&mut theme.color_palettes.dark, leaf, full_path, hex);
    }
    updated
}

fn assign_palette_color(
    palette: &mut ColorPalette,
    leaf: &str,
    full_path: &str,
    hex: &str,
) -> bool {
    let key = match leaf {
        "primary" | "brand" => "primary",
        "on_primary" | "onprimary" => "on_primary",
        "primary_container" | "primarycontainer" => "primary_container",
        "on_primary_container" => "on_primary_container",
        "secondary" | "accent" => "secondary",
        "on_secondary" => "on_secondary",
        "secondary_container" => "secondary_container",
        "on_secondary_container" => "on_secondary_container",
        "tertiary" => "tertiary",
        "on_tertiary" => "on_tertiary",
        "tertiary_container" => "tertiary_container",
        "on_tertiary_container" => "on_tertiary_container",
        "error" | "danger" => "error",
        "on_error" => "on_error",
        "error_container" => "error_container",
        "on_error_container" => "on_error_container",
        "surface" | "card" => "surface",
        "on_surface" | "text" | "foreground" => "on_surface",
        "surface_variant" => "surface_variant",
        "on_surface_variant" | "muted" => "on_surface_variant",
        "outline" | "border" => "outline",
        "outline_variant" => "outline_variant",
        "background" | "bg" => "background",
        "on_background" => "on_background",
        _ if full_path.contains("brand.primary") => "primary",
        _ if full_path.contains("color.primary") => "primary",
        _ if full_path.contains("color.secondary") => "secondary",
        _ if full_path.contains("color.background") => "background",
        _ if full_path.contains("color.surface") => "surface",
        _ if full_path.contains("color.error") => "error",
        _ => return false,
    };

    match key {
        "primary" => palette.primary = hex.to_string(),
        "on_primary" => palette.on_primary = hex.to_string(),
        "primary_container" => palette.primary_container = hex.to_string(),
        "on_primary_container" => palette.on_primary_container = hex.to_string(),
        "secondary" => palette.secondary = hex.to_string(),
        "on_secondary" => palette.on_secondary = hex.to_string(),
        "secondary_container" => palette.secondary_container = hex.to_string(),
        "on_secondary_container" => palette.on_secondary_container = hex.to_string(),
        "tertiary" => palette.tertiary = hex.to_string(),
        "on_tertiary" => palette.on_tertiary = hex.to_string(),
        "tertiary_container" => palette.tertiary_container = hex.to_string(),
        "on_tertiary_container" => palette.on_tertiary_container = hex.to_string(),
        "error" => palette.error = hex.to_string(),
        "on_error" => palette.on_error = hex.to_string(),
        "error_container" => palette.error_container = hex.to_string(),
        "on_error_container" => palette.on_error_container = hex.to_string(),
        "surface" => palette.surface = hex.to_string(),
        "on_surface" => palette.on_surface = hex.to_string(),
        "surface_variant" => palette.surface_variant = hex.to_string(),
        "on_surface_variant" => palette.on_surface_variant = hex.to_string(),
        "outline" => palette.outline = hex.to_string(),
        "outline_variant" => palette.outline_variant = hex.to_string(),
        "background" => palette.background = hex.to_string(),
        "on_background" => palette.on_background = hex.to_string(),
        _ => return false,
    }
    true
}

fn apply_spacing_token(leaf: &str, px: f64, theme: &mut ThemeConfig) -> bool {
    match leaf {
        "none" | "0" => theme.spacing.none = px,
        "xs" | "1" => theme.spacing.xs = px,
        "sm" | "2" => theme.spacing.sm = px,
        "md" | "3" | "base" => theme.spacing.md = px,
        "lg" | "4" => theme.spacing.lg = px,
        "xl" | "5" => theme.spacing.xl = px,
        "xxl" | "2xl" | "6" => theme.spacing.xxl = px,
        _ => return false,
    }
    true
}

fn apply_radius_token(leaf: &str, px: f64, theme: &mut ThemeConfig) -> bool {
    match leaf {
        "none" | "0" => theme.border_radii.none = px,
        "sm" | "small" => theme.border_radii.sm = px,
        "md" | "medium" | "base" => theme.border_radii.md = px,
        "lg" | "large" => theme.border_radii.lg = px,
        "xl" => theme.border_radii.xl = px,
        "full" | "pill" | "round" => theme.border_radii.full = px,
        _ => return false,
    }
    true
}

fn parse_type_style(
    value: &Value,
    tokens: &BTreeMap<String, RawToken>,
    warnings: &mut Vec<String>,
    origin_key: &str,
) -> Option<TypeStyle> {
    let obj = value.as_object()?;
    let font_family = obj
        .get("fontFamily")
        .or_else(|| obj.get("font_family"))
        .and_then(|v| resolve_alias(v, tokens, warnings, origin_key))
        .and_then(|v| v.as_str().map(ToString::to_string))
        .unwrap_or_else(|| "system-ui".to_string());
    let font_weight = obj
        .get("fontWeight")
        .or_else(|| obj.get("font_weight"))
        .and_then(|v| resolve_alias(v, tokens, warnings, origin_key))
        .map(|v| {
            if let Some(s) = v.as_str() {
                s.to_string()
            } else {
                v.to_string()
            }
        })
        .unwrap_or_else(|| "normal".to_string());
    let font_size = obj
        .get("fontSize")
        .or_else(|| obj.get("font_size"))
        .and_then(|v| resolve_alias(v, tokens, warnings, origin_key))
        .and_then(|v| parse_dimension_px(&v))
        .unwrap_or(14.0);
    let line_height = obj
        .get("lineHeight")
        .or_else(|| obj.get("line_height"))
        .and_then(|v| resolve_alias(v, tokens, warnings, origin_key))
        .and_then(|v| parse_dimension_px(&v))
        .map(|lh| if lh < 4.0 { lh * font_size } else { lh })
        .unwrap_or(font_size * 1.4);
    let letter_spacing = obj
        .get("letterSpacing")
        .or_else(|| obj.get("letter_spacing"))
        .and_then(|v| resolve_alias(v, tokens, warnings, origin_key))
        .and_then(|v| parse_dimension_px(&v))
        .unwrap_or(0.0);

    Some(TypeStyle {
        font_family,
        font_weight,
        font_size,
        line_height,
        letter_spacing,
    })
}

fn apply_typography_token(
    leaf: &str,
    full_path: &str,
    style: TypeStyle,
    theme: &mut ThemeConfig,
) -> bool {
    match leaf {
        "display_large" => theme.typography.display_large = style,
        "display_medium" => theme.typography.display_medium = style,
        "display_small" => theme.typography.display_small = style,
        "headline_large" | "h1" | "heading" => theme.typography.headline_large = style,
        "headline_medium" | "h2" => theme.typography.headline_medium = style,
        "headline_small" | "h3" => theme.typography.headline_small = style,
        "title_large" => theme.typography.title_large = style,
        "title_medium" => theme.typography.title_medium = style,
        "title_small" => theme.typography.title_small = style,
        "body_large" => theme.typography.body_large = style,
        "body_medium" | "body" => theme.typography.body_medium = style,
        "body_small" => theme.typography.body_small = style,
        "label_large" => theme.typography.label_large = style,
        "label_medium" | "label" => theme.typography.label_medium = style,
        "label_small" => theme.typography.label_small = style,
        _ if full_path.contains("heading") => theme.typography.headline_medium = style,
        _ if full_path.contains("body") => theme.typography.body_medium = style,
        _ if full_path.contains("label") => theme.typography.label_medium = style,
        _ => return false,
    }
    true
}

fn parse_shadow_token(leaf: &str, value: &Value) -> Option<ShadowToken> {
    let target = if let Some(arr) = value.as_array() {
        arr.first()?.as_object()?
    } else {
        value.as_object()?
    };
    let offset_x = target
        .get("x")
        .or_else(|| target.get("offsetX"))
        .and_then(parse_dimension_px)
        .unwrap_or(0.0);
    let offset_y = target
        .get("y")
        .or_else(|| target.get("offsetY"))
        .and_then(parse_dimension_px)
        .unwrap_or(2.0);
    let blur_radius = target
        .get("blur")
        .or_else(|| target.get("blurRadius"))
        .and_then(parse_dimension_px)
        .unwrap_or(4.0);
    let spread_radius = target
        .get("spread")
        .or_else(|| target.get("spreadRadius"))
        .and_then(parse_dimension_px)
        .unwrap_or(0.0);
    let color = target
        .get("color")
        .and_then(normalize_color_string)
        .unwrap_or_else(|| "#00000033".to_string());

    Some(ShadowToken {
        name: leaf.to_string(),
        offset_x,
        offset_y,
        blur_radius,
        spread_radius,
        color,
    })
}
