use rux_ast::document::RuxDocument;
use rux_ast::widget::{
    AnimatedProperty, AnimationDefinition, AnimationLoopMode, InterpolationCurve, WidgetNode,
};

use crate::plugin::{GeneratedFile, TargetFramework};
use crate::sanitizer::to_snake_case;

fn collect_animations<'a>(
    node: &'a WidgetNode,
    out: &mut Vec<(&'a WidgetNode, &'a AnimationDefinition)>,
) {
    for anim in &node.animations {
        out.push((node, anim));
    }
    for child in &node.children {
        collect_animations(child, out);
    }
}

pub fn has_animations(doc: &RuxDocument) -> bool {
    let mut collected = Vec::new();
    collect_animations(&doc.root, &mut collected);
    !collected.is_empty()
}

fn rust_curve_variant(curve: &InterpolationCurve) -> &'static str {
    match curve {
        InterpolationCurve::Linear => "EasingCurve::Linear",
        InterpolationCurve::EaseIn => "EasingCurve::EaseIn",
        InterpolationCurve::EaseOut => "EasingCurve::EaseOut",
        InterpolationCurve::EaseInOut => "EasingCurve::EaseInOut",
        InterpolationCurve::Spring => "EasingCurve::Spring",
        InterpolationCurve::Bounce => "EasingCurve::Bounce",
    }
}

fn rust_loop_variant(anim: &AnimationDefinition) -> &'static str {
    match anim.loop_mode {
        Some(AnimationLoopMode::Loop) => "LoopMode::Loop",
        Some(AnimationLoopMode::PingPong) => "LoopMode::PingPong",
        Some(AnimationLoopMode::Once) => "LoopMode::Once",
        None => {
            if anim.auto_reverse.unwrap_or(false) {
                "LoopMode::PingPong"
            } else {
                "LoopMode::Once"
            }
        }
    }
}

fn json_val_to_f32(val: &serde_json::Value) -> f32 {
    match val {
        serde_json::Value::Number(n) => n.as_f64().unwrap_or(0.0) as f32,
        serde_json::Value::String(s) => s.trim().parse::<f32>().unwrap_or(0.0),
        _ => 0.0,
    }
}

pub fn generate_animations_file(
    doc: &RuxDocument,
    _framework: TargetFramework,
) -> Option<GeneratedFile> {
    let mut entries = Vec::new();
    collect_animations(&doc.root, &mut entries);
    if entries.is_empty() {
        return None;
    }

    let mut content = String::new();
    content.push_str("#[derive(Debug, Clone, Copy, PartialEq, Eq)]\n");
    content.push_str("pub enum EasingCurve {\n");
    content.push_str("    Linear,\n");
    content.push_str("    EaseIn,\n");
    content.push_str("    EaseOut,\n");
    content.push_str("    EaseInOut,\n");
    content.push_str("    Spring,\n");
    content.push_str("    Bounce,\n");
    content.push_str("}\n\n");

    content.push_str("#[derive(Debug, Clone, Copy, PartialEq, Eq)]\n");
    content.push_str("pub enum LoopMode {\n");
    content.push_str("    Once,\n");
    content.push_str("    Loop,\n");
    content.push_str("    PingPong,\n");
    content.push_str("}\n\n");

    content.push_str("#[derive(Debug, Clone, Copy, PartialEq)]\n");
    content.push_str("pub struct Keyframe {\n");
    content.push_str("    pub time_ms: f32,\n");
    content.push_str("    pub value: f32,\n");
    content.push_str("    pub easing: EasingCurve,\n");
    content.push_str("}\n\n");

    content.push_str("pub fn evaluate_easing(curve: EasingCurve, raw_t: f32, stiffness: f32, damping: f32) -> f32 {\n");
    content.push_str("    let t = raw_t.clamp(0.0, 1.0);\n");
    content.push_str("    match curve {\n");
    content.push_str("        EasingCurve::Linear => t,\n");
    content.push_str("        EasingCurve::EaseIn => t * t * t,\n");
    content.push_str("        EasingCurve::EaseOut => {\n");
    content.push_str("            let inv = 1.0 - t;\n");
    content.push_str("            1.0 - inv * inv * inv\n");
    content.push_str("        }\n");
    content.push_str("        EasingCurve::EaseInOut => {\n");
    content.push_str("            if t < 0.5 {\n");
    content.push_str("                4.0 * t * t * t\n");
    content.push_str("            } else {\n");
    content.push_str("                1.0 - (-2.0 * t + 2.0).powi(3) / 2.0\n");
    content.push_str("            }\n");
    content.push_str("        }\n");
    content.push_str("        EasingCurve::Spring => {\n");
    content.push_str("            let omega = stiffness.max(10.0).sqrt().max(1.0);\n");
    content.push_str("            let zeta = (damping / (2.0 * omega)).clamp(0.15, 2.0);\n");
    content.push_str("            let raw = 1.0 - (-zeta * omega * t * 0.45).exp() * (omega * t * 0.45).cos();\n");
    content.push_str(
        "            let end_raw = 1.0 - (-zeta * omega * 0.45).exp() * (omega * 0.45).cos();\n",
    );
    content.push_str("            if end_raw.abs() > f32::EPSILON { raw / end_raw } else { t }\n");
    content.push_str("        }\n");
    content.push_str("        EasingCurve::Bounce => {\n");
    content.push_str("            let n1 = 7.5625;\n");
    content.push_str("            let d1 = 2.75;\n");
    content.push_str("            if t < 1.0 / d1 {\n");
    content.push_str("                n1 * t * t\n");
    content.push_str("            } else if t < 2.0 / d1 {\n");
    content.push_str("                let u = t - 1.5 / d1;\n");
    content.push_str("                n1 * u * u + 0.75\n");
    content.push_str("            } else if t < 2.5 / d1 {\n");
    content.push_str("                let u = t - 2.25 / d1;\n");
    content.push_str("                n1 * u * u + 0.9375\n");
    content.push_str("            } else {\n");
    content.push_str("                let u = t - 2.625 / d1;\n");
    content.push_str("                n1 * u * u + 0.984375\n");
    content.push_str("            }\n");
    content.push_str("        }\n");
    content.push_str("    }\n");
    content.push_str("}\n\n");

    content.push_str("pub fn interpolate_keyframes(\n");
    content.push_str("    keyframes: &[Keyframe],\n");
    content.push_str("    elapsed_ms: f32,\n");
    content.push_str("    delay_ms: f32,\n");
    content.push_str("    duration_ms: f32,\n");
    content.push_str("    loop_mode: LoopMode,\n");
    content.push_str("    stiffness: f32,\n");
    content.push_str("    damping: f32,\n");
    content.push_str(") -> f32 {\n");
    content.push_str("    if keyframes.is_empty() {\n");
    content.push_str("        return 0.0;\n");
    content.push_str("    }\n");
    content.push_str("    if elapsed_ms < delay_ms {\n");
    content.push_str("        return keyframes[0].value;\n");
    content.push_str("    }\n");
    content.push_str("    let dur = duration_ms.max(1.0);\n");
    content.push_str("    let active_ms = elapsed_ms - delay_ms;\n");
    content.push_str("    let local_ms = match loop_mode {\n");
    content.push_str("        LoopMode::Once => active_ms.clamp(0.0, dur),\n");
    content.push_str("        LoopMode::Loop => active_ms % dur,\n");
    content.push_str("        LoopMode::PingPong => {\n");
    content.push_str("            let cycle = (active_ms / dur).floor() as i32;\n");
    content.push_str("            let rem = active_ms % dur;\n");
    content.push_str("            if cycle % 2 == 1 { dur - rem } else { rem }\n");
    content.push_str("        }\n");
    content.push_str("    };\n");
    content.push_str("    if local_ms <= keyframes[0].time_ms {\n");
    content.push_str("        return keyframes[0].value;\n");
    content.push_str("    }\n");
    content.push_str("    let last_idx = keyframes.len() - 1;\n");
    content.push_str("    if local_ms >= keyframes[last_idx].time_ms {\n");
    content.push_str("        return keyframes[last_idx].value;\n");
    content.push_str("    }\n");
    content.push_str("    for pair in keyframes.windows(2) {\n");
    content.push_str("        let k0 = pair[0];\n");
    content.push_str("        let k1 = pair[1];\n");
    content.push_str("        if local_ms >= k0.time_ms && local_ms <= k1.time_ms {\n");
    content.push_str("            let span = (k1.time_ms - k0.time_ms).max(1.0);\n");
    content.push_str("            let t = (local_ms - k0.time_ms) / span;\n");
    content
        .push_str("            let eased = evaluate_easing(k1.easing, t, stiffness, damping);\n");
    content.push_str("            return k0.value + (k1.value - k0.value) * eased;\n");
    content.push_str("        }\n");
    content.push_str("    }\n");
    content.push_str("    keyframes[last_idx].value\n");
    content.push_str("}\n\n");

    for (idx, (node, anim)) in entries.iter().enumerate() {
        let snake_base = format!(
            "{}_{}_{}",
            to_snake_case(&node.id),
            to_snake_case(&anim.id),
            idx
        );
        let const_ident = snake_base.to_uppercase();
        let fn_ident = format!("sample_{}", snake_base);
        let delay = anim.delay_ms.unwrap_or(0.0) as f32;
        let duration = anim.duration_ms.max(1.0) as f32;
        let stiffness = anim.spring_stiffness.unwrap_or(180.0) as f32;
        let damping = anim.spring_damping.unwrap_or(12.0) as f32;
        let loop_mode = rust_loop_variant(anim);

        content.push_str(&format!(
            "pub const {}_KEYFRAMES: &[Keyframe] = &[\n",
            const_ident
        ));
        if let Some(ref kfs) = anim.keyframes {
            if kfs.len() >= 2 {
                let mut sorted = kfs.clone();
                sorted.sort_by(|a, b| {
                    a.time_ms
                        .partial_cmp(&b.time_ms)
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                for kf in &sorted {
                    let c = rust_curve_variant(kf.easing.as_ref().unwrap_or(&anim.curve));
                    content.push_str(&format!(
                        "    Keyframe {{ time_ms: {:.1}, value: {:.3}, easing: {} }},\n",
                        kf.time_ms as f32,
                        json_val_to_f32(&kf.value),
                        c
                    ));
                }
            } else {
                let c = rust_curve_variant(&anim.curve);
                content.push_str(&format!(
                    "    Keyframe {{ time_ms: 0.0, value: {:.3}, easing: {} }},\n",
                    json_val_to_f32(&anim.from_value),
                    c
                ));
                content.push_str(&format!(
                    "    Keyframe {{ time_ms: {:.1}, value: {:.3}, easing: {} }},\n",
                    duration,
                    json_val_to_f32(&anim.to_value),
                    c
                ));
            }
        } else {
            let c = rust_curve_variant(&anim.curve);
            content.push_str(&format!(
                "    Keyframe {{ time_ms: 0.0, value: {:.3}, easing: {} }},\n",
                json_val_to_f32(&anim.from_value),
                c
            ));
            content.push_str(&format!(
                "    Keyframe {{ time_ms: {:.1}, value: {:.3}, easing: {} }},\n",
                duration,
                json_val_to_f32(&anim.to_value),
                c
            ));
        }
        content.push_str("];\n\n");

        content.push_str(&format!("pub fn {}(elapsed_ms: f32) -> f32 {{\n", fn_ident));
        content.push_str(&format!(
            "    interpolate_keyframes({}_KEYFRAMES, elapsed_ms, {:.1}, {:.1}, {}, {:.1}, {:.1})\n",
            const_ident, delay, duration, loop_mode, stiffness, damping
        ));
        content.push_str("}\n\n");
    }

    Some(GeneratedFile {
        filename: "animations.rs".to_string(),
        content,
        file_type: "rust".to_string(),
    })
}

pub fn generate_slint_animate_blocks(node: &WidgetNode) -> Vec<String> {
    node.animations
        .iter()
        .map(|anim| {
            let slint_prop = match anim.property {
                AnimatedProperty::Opacity => "opacity",
                AnimatedProperty::Width => "width",
                AnimatedProperty::Height => "height",
                AnimatedProperty::TranslationX => "x",
                AnimatedProperty::TranslationY => "y",
                AnimatedProperty::BackgroundColor => "background",
                AnimatedProperty::Scale | AnimatedProperty::Rotation => "opacity",
            };
            let slint_easing = match anim.curve {
                InterpolationCurve::Linear => "linear",
                InterpolationCurve::EaseIn => "ease-in",
                InterpolationCurve::EaseOut => "ease-out",
                InterpolationCurve::EaseInOut
                | InterpolationCurve::Spring
                | InterpolationCurve::Bounce => "ease-in-out",
            };
            let delay = anim.delay_ms.unwrap_or(0.0).round() as i64;
            let dur = anim.duration_ms.max(1.0).round() as i64;
            format!(
                "animate {} {{ duration: {}ms; delay: {}ms; easing: {}; }}",
                slint_prop, dur, delay, slint_easing
            )
        })
        .collect()
}

pub fn generate_dioxus_keyframes_css(doc: &RuxDocument) -> String {
    let mut entries = Vec::new();
    collect_animations(&doc.root, &mut entries);
    if entries.is_empty() {
        return String::new();
    }

    let mut css = String::new();
    for (node, anim) in entries {
        let name = format!(
            "rux_{}_{}",
            to_snake_case(&node.id),
            to_snake_case(&anim.id)
        );
        let prop_css = |val: &serde_json::Value| -> String {
            match anim.property {
                AnimatedProperty::Opacity => format!("opacity: {:.3};", json_val_to_f32(val)),
                AnimatedProperty::Scale => {
                    format!("transform: scale({:.3});", json_val_to_f32(val))
                }
                AnimatedProperty::TranslationX => {
                    format!("transform: translateX({:.1}px);", json_val_to_f32(val))
                }
                AnimatedProperty::TranslationY => {
                    format!("transform: translateY({:.1}px);", json_val_to_f32(val))
                }
                AnimatedProperty::Rotation => {
                    format!("transform: rotate({:.1}deg);", json_val_to_f32(val))
                }
                AnimatedProperty::Width => format!("width: {:.1}px;", json_val_to_f32(val)),
                AnimatedProperty::Height => format!("height: {:.1}px;", json_val_to_f32(val)),
                AnimatedProperty::BackgroundColor => {
                    format!("background-color: {};", val.as_str().unwrap_or("#3b82f6"))
                }
            }
        };
        css.push_str(&format!("@keyframes {} {{\n", name));
        if let Some(ref kfs) = anim.keyframes {
            if kfs.len() >= 2 {
                let mut sorted = kfs.clone();
                sorted.sort_by(|a, b| {
                    a.time_ms
                        .partial_cmp(&b.time_ms)
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                let total = sorted
                    .last()
                    .map(|k| k.time_ms)
                    .unwrap_or(anim.duration_ms)
                    .max(1.0);
                for kf in &sorted {
                    let pct = ((kf.time_ms / total) * 100.0).clamp(0.0, 100.0);
                    css.push_str(&format!("    {:.0}% {{ {} }}\n", pct, prop_css(&kf.value)));
                }
            } else {
                css.push_str(&format!("    0% {{ {} }}\n", prop_css(&anim.from_value)));
                css.push_str(&format!("    100% {{ {} }}\n", prop_css(&anim.to_value)));
            }
        } else {
            css.push_str(&format!("    0% {{ {} }}\n", prop_css(&anim.from_value)));
            css.push_str(&format!("    100% {{ {} }}\n", prop_css(&anim.to_value)));
        }
        css.push_str("}\n\n");
    }
    css
}
