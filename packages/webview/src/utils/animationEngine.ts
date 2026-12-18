import type {
    AnimatedProperty,
    AnimationDefinition,
    AnimationKeyframe,
    InterpolationCurve,
    WidgetNode,
} from "@ruxel/shared-types";

export function evaluateEasing(
    curve: InterpolationCurve,
    rawT: number,
    springStiffness: number = 180,
    springDamping: number = 12
): number {
    const t = Math.max(0, Math.min(1, rawT));
    if (t === 0) return 0;
    if (t === 1) return 1;

    switch (curve) {
        case "linear":
            return t;
        case "ease_in":
            return t * t * t;
        case "ease_out": {
            const inv = 1 - t;
            return 1 - inv * inv * inv;
        }
        case "ease_in_out":
            return t < 0.5
                ? 4 * t * t * t
                : 1 - Math.pow(-2 * t + 2, 3) / 2;
        case "spring": {
            const omega = Math.max(1, Math.sqrt(Math.max(10, springStiffness)));
            const dampingRatio = Math.max(0.15, Math.min(2.0, springDamping / (2 * omega)));
            const decay = Math.exp(-dampingRatio * omega * t * 0.45);
            const raw = 1 - decay * Math.cos(omega * t * 0.45);
            const endRaw = 1 - Math.exp(-dampingRatio * omega * 0.45) * Math.cos(omega * 0.45);
            return endRaw !== 0 ? raw / endRaw : t;
        }
        case "bounce": {
            const n1 = 7.5625;
            const d1 = 2.75;
            if (t < 1 / d1) {
                return n1 * t * t;
            } else if (t < 2 / d1) {
                const u = t - 1.5 / d1;
                return n1 * u * u + 0.75;
            } else if (t < 2.5 / d1) {
                const u = t - 2.25 / d1;
                return n1 * u * u + 0.9375;
            } else {
                const u = t - 2.625 / d1;
                return n1 * u * u + 0.984375;
            }
        }
        default:
            return t;
    }
}

function parseHexChannel(hex: string): [number, number, number] | null {
    const clean = hex.trim().replace(/^#/, "");
    if (clean.length === 3) {
        const r = parseInt(clean[0] + clean[0], 16);
        const g = parseInt(clean[1] + clean[1], 16);
        const b = parseInt(clean[2] + clean[2], 16);
        if ([r, g, b].some(Number.isNaN)) return null;
        return [r, g, b];
    }
    if (clean.length >= 6) {
        const r = parseInt(clean.slice(0, 2), 16);
        const g = parseInt(clean.slice(2, 4), 16);
        const b = parseInt(clean.slice(4, 6), 16);
        if ([r, g, b].some(Number.isNaN)) return null;
        return [r, g, b];
    }
    return null;
}

export function interpolateColorHex(fromHex: string, toHex: string, t: number): string {
    const c1 = parseHexChannel(fromHex);
    const c2 = parseHexChannel(toHex);
    if (!c1 || !c2) {
        return t < 0.5 ? fromHex : toHex;
    }
    const clamped = Math.max(0, Math.min(1, t));
    const toHexByte = (n: number) =>
        Math.max(0, Math.min(255, Math.round(n)))
            .toString(16)
            .padStart(2, "0");
    return `#${toHexByte(c1[0] + (c2[0] - c1[0]) * clamped)}${toHexByte(
        c1[1] + (c2[1] - c1[1]) * clamped
    )}${toHexByte(c1[2] + (c2[2] - c1[2]) * clamped)}`;
}

export function getNormalizedKeyframes(anim: AnimationDefinition): readonly AnimationKeyframe[] {
    if (anim.keyframes && anim.keyframes.length >= 2) {
        return [...anim.keyframes].sort((a, b) => a.time_ms - b.time_ms);
    }
    const duration = Math.max(1, anim.duration_ms || 600);
    return [
        { id: "kf_start", time_ms: 0, value: anim.from_value, easing: anim.curve },
        { id: "kf_end", time_ms: duration, value: anim.to_value, easing: anim.curve },
    ];
}

export function evaluateAnimationAtTime(
    anim: AnimationDefinition,
    globalTimeMs: number
): number | string | null {
    const delay = Math.max(0, anim.delay_ms ?? 0);
    const keyframes = getNormalizedKeyframes(anim);
    const lastKfTime = keyframes[keyframes.length - 1]?.time_ms ?? 0;
    const duration = Math.max(1, lastKfTime, anim.duration_ms || 1);

    if (globalTimeMs < delay) {
        return keyframes[0]?.value ?? anim.from_value;
    }

    const elapsed = globalTimeMs - delay;
    const effectiveLoopMode =
        anim.loop_mode ?? (anim.auto_reverse ? "ping_pong" : "once");

    let localTimeMs: number;
    if (effectiveLoopMode === "loop") {
        localTimeMs = elapsed % duration;
    } else if (effectiveLoopMode === "ping_pong") {
        const cycle = Math.floor(elapsed / duration);
        const rem = elapsed % duration;
        localTimeMs = cycle % 2 === 1 ? duration - rem : rem;
    } else {
        localTimeMs = Math.min(duration, Math.max(0, elapsed));
    }

    if (localTimeMs <= keyframes[0].time_ms) {
        return keyframes[0].value;
    }
    const last = keyframes[keyframes.length - 1];
    if (localTimeMs >= last.time_ms) {
        return last.value;
    }

    for (let i = 0; i < keyframes.length - 1; i++) {
        const k0 = keyframes[i];
        const k1 = keyframes[i + 1];
        if (localTimeMs >= k0.time_ms && localTimeMs <= k1.time_ms) {
            const span = Math.max(1, k1.time_ms - k0.time_ms);
            const rawT = (localTimeMs - k0.time_ms) / span;
            const easedT = evaluateEasing(
                k1.easing ?? anim.curve,
                rawT,
                anim.spring_stiffness,
                anim.spring_damping
            );

            if (anim.property === "background_color" || (typeof k0.value === "string" && typeof k1.value === "string")) {
                return interpolateColorHex(String(k0.value), String(k1.value), easedT);
            }
            const n0 = Number(k0.value);
            const n1 = Number(k1.value);
            if (!Number.isNaN(n0) && !Number.isNaN(n1)) {
                return n0 + (n1 - n0) * easedT;
            }
            return easedT < 0.5 ? k0.value : k1.value;
        }
    }

    return last.value;
}

export function evaluateNodeAnimatedStyles(
    node: WidgetNode,
    globalTimeMs: number
): Record<string, string | number> {
    if (!node.animations || node.animations.length === 0) {
        return {};
    }

    const styles: Record<string, string | number> = {};
    let tx = 0;
    let ty = 0;
    let scaleVal: number | null = null;
    let rotateDeg: number | null = null;

    for (const anim of node.animations) {
        const val = evaluateAnimationAtTime(anim, globalTimeMs);
        if (val === null) continue;

        switch (anim.property as AnimatedProperty) {
            case "opacity":
                styles.opacity = Math.max(0, Math.min(1, Number(val) || 0));
                break;
            case "scale":
                scaleVal = Number(val);
                break;
            case "translation_x":
                tx = Number(val) || 0;
                break;
            case "translation_y":
                ty = Number(val) || 0;
                break;
            case "rotation":
                rotateDeg = Number(val) || 0;
                break;
            case "width":
                styles.width = `${Math.max(1, Number(val) || 0)}px`;
                break;
            case "height":
                styles.height = `${Math.max(1, Number(val) || 0)}px`;
                break;
            case "background_color":
                styles.backgroundColor = String(val);
                break;
        }
    }

    const transformParts: string[] = [];
    if (tx !== 0 || ty !== 0) {
        transformParts.push(`translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`);
    }
    if (scaleVal !== null && !Number.isNaN(scaleVal)) {
        transformParts.push(`scale(${scaleVal.toFixed(3)})`);
    }
    if (rotateDeg !== null && !Number.isNaN(rotateDeg)) {
        transformParts.push(`rotate(${rotateDeg.toFixed(1)}deg)`);
    }
    if (transformParts.length > 0) {
        styles.transform = transformParts.join(" ");
    }

    return styles;
}

function syncAnimationSummaryFromKeyframes(
    anim: AnimationDefinition,
    keyframes: readonly AnimationKeyframe[]
): AnimationDefinition {
    const sorted = [...keyframes].sort((a, b) => a.time_ms - b.time_ms);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    return {
        ...anim,
        keyframes: sorted,
        from_value: first ? first.value : anim.from_value,
        to_value: last ? last.value : anim.to_value,
        duration_ms: last ? Math.max(50, last.time_ms) : anim.duration_ms,
    };
}

export function addKeyframeToAnimation(
    anim: AnimationDefinition,
    timeMs: number,
    value?: number | string,
    easing?: InterpolationCurve
): AnimationDefinition {
    const base = getNormalizedKeyframes(anim);
    const clampedTime = Math.max(0, Math.round(timeMs));
    const sampledVal =
        value !== undefined
            ? value
            : evaluateAnimationAtTime(anim, clampedTime + (anim.delay_ms ?? 0)) ?? anim.to_value;
    const newKf: AnimationKeyframe = {
        id: `kf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        time_ms: clampedTime,
        value: sampledVal,
        easing: easing ?? anim.curve,
    };
    return syncAnimationSummaryFromKeyframes(anim, [...base, newKf]);
}

export function moveKeyframeInAnimation(
    anim: AnimationDefinition,
    keyframeId: string,
    newTimeMs: number
): AnimationDefinition {
    const base = getNormalizedKeyframes(anim);
    const clamped = Math.max(0, Math.round(newTimeMs));
    const updated = base.map((kf) =>
        kf.id === keyframeId ? { ...kf, time_ms: clamped } : kf
    );
    return syncAnimationSummaryFromKeyframes(anim, updated);
}

export function updateKeyframeInAnimation(
    anim: AnimationDefinition,
    keyframeId: string,
    patch: Partial<AnimationKeyframe>
): AnimationDefinition {
    const base = getNormalizedKeyframes(anim);
    const updated = base.map((kf) =>
        kf.id === keyframeId ? { ...kf, ...patch } : kf
    );
    return syncAnimationSummaryFromKeyframes(anim, updated);
}

export function deleteKeyframeFromAnimation(
    anim: AnimationDefinition,
    keyframeId: string
): AnimationDefinition {
    const base = getNormalizedKeyframes(anim);
    if (base.length <= 2) {
        return anim;
    }
    const filtered = base.filter((kf) => kf.id !== keyframeId);
    if (filtered.length < 2) {
        return anim;
    }
    return syncAnimationSummaryFromKeyframes(anim, filtered);
}
