import { FC, useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
    type AnimatedProperty,
    type AnimationDefinition,
    type AnimationLoopMode,
    type AnimationTrigger,
    type InterpolationCurve,
    type WidgetNode,
    DOCS_URLS,
} from "@ruxel/shared-types";
import { DocsLinkButton } from "../components/DocsLinkButton";
import { useEditorStore } from "../state/editorStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { findNodeById, updateNodeProperty } from "../utils/treeTraversal";
import { getWidgetTypeLabel, getWidgetTypeIcon } from "../utils/widgetFactory";
import {
    addKeyframeToAnimation,
    deleteKeyframeFromAnimation,
    getNormalizedKeyframes,
    moveKeyframeInAnimation,
    updateKeyframeInAnimation,
} from "../utils/animationEngine";

interface AnimationTimelineProps {
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

const TRIGGER_OPTIONS: readonly { readonly value: AnimationTrigger; readonly label: string }[] = [
    { value: "on_mount", label: "On Mount" },
    { value: "on_hover", label: "On Hover" },
    { value: "on_click", label: "On Click" },
    { value: "state_change", label: "State Change" },
];

const PROPERTY_OPTIONS: readonly {
    readonly value: AnimatedProperty;
    readonly label: string;
    readonly defaultFrom: number | string;
    readonly defaultTo: number | string;
}[] = [
    { value: "opacity", label: "Opacity (0..1)", defaultFrom: 0, defaultTo: 1 },
    { value: "scale", label: "Scale (0.5..2.0)", defaultFrom: 0.8, defaultTo: 1.0 },
    { value: "translation_x", label: "Translate X (px)", defaultFrom: -40, defaultTo: 0 },
    { value: "translation_y", label: "Translate Y (px)", defaultFrom: 30, defaultTo: 0 },
    { value: "rotation", label: "Rotation (deg)", defaultFrom: -15, defaultTo: 0 },
    { value: "width", label: "Width (px)", defaultFrom: 80, defaultTo: 160 },
    { value: "height", label: "Height (px)", defaultFrom: 30, defaultTo: 60 },
    { value: "background_color", label: "Color (Hex)", defaultFrom: "#3b82f6", defaultTo: "#10b981" },
];

const CURVE_OPTIONS: readonly { readonly value: InterpolationCurve; readonly label: string }[] = [
    { value: "linear", label: "Linear" },
    { value: "ease_in", label: "Ease In" },
    { value: "ease_out", label: "Ease Out" },
    { value: "ease_in_out", label: "Ease In Out" },
    { value: "spring", label: "Spring" },
    { value: "bounce", label: "Bounce" },
];

const LOOP_OPTIONS: readonly { readonly value: AnimationLoopMode; readonly label: string }[] = [
    { value: "once", label: "Once" },
    { value: "loop", label: "Loop" },
    { value: "ping_pong", label: "Ping-Pong" },
];

export const AnimationTimeline: FC<AnimationTimelineProps> = ({
    onDocumentChange,
}) => {
    const document = useEditorStore((state) => state.document);
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const isAnimationTimelineOpen = useEditorStore((state) => state.isAnimationTimelineOpen);
    const setIsAnimationTimelineOpen = useEditorStore((state) => state.setIsAnimationTimelineOpen);
    const animationPreviewActive = useEditorStore((state) => state.animationPreviewActive);
    const setAnimationPreviewActive = useEditorStore((state) => state.setAnimationPreviewActive);
    const animationIsPlaying = useEditorStore((state) => state.animationIsPlaying);
    const setAnimationIsPlaying = useEditorStore((state) => state.setAnimationIsPlaying);
    const animationCurrentTimeMs = useEditorStore((state) => state.animationCurrentTimeMs);
    const setAnimationCurrentTimeMs = useEditorStore((state) => state.setAnimationCurrentTimeMs);
    const resetAnimationPlayback = useEditorStore((state) => state.resetAnimationPlayback);

    const { executeNodeMutation } = useDocumentMutation(onDocumentChange);

    const [timelineMaxMs, setTimelineMaxMs] = useState(1500);
    const [selectedAnimId, setSelectedAnimId] = useState<string | null>(null);
    const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(null);
    const [draggingScrubber, setDraggingScrubber] = useState(false);
    const [draggingKf, setDraggingKf] = useState<{
        readonly animId: string;
        readonly keyframeId: string;
        readonly previewTimeMs: number;
    } | null>(null);

    const rulerRef = useRef<HTMLDivElement>(null);
    const draggingKfRef = useRef(draggingKf);
    draggingKfRef.current = draggingKf;

    const selectedNode: WidgetNode | null = useMemo(() => {
        if (!document || !selectedNodeId) {
            return null;
        }
        return findNodeById(document.root, selectedNodeId);
    }, [document, selectedNodeId]);

    const animations: readonly AnimationDefinition[] = selectedNode?.animations ?? [];

    useEffect(() => {
        if (animations.length > 0 && (!selectedAnimId || !animations.some((a) => a.id === selectedAnimId))) {
            setSelectedAnimId(animations[0].id);
        } else if (animations.length === 0) {
            setSelectedAnimId(null);
            setSelectedKeyframeId(null);
        }
    }, [animations, selectedAnimId]);

    useEffect(() => {
        if (!animationIsPlaying) {
            return;
        }
        const interval = setInterval(() => {
            const current = useEditorStore.getState().animationCurrentTimeMs;
            const next = current + 30;
            setAnimationCurrentTimeMs(next >= timelineMaxMs ? 0 : next);
        }, 30);
        return () => clearInterval(interval);
    }, [animationIsPlaying, timelineMaxMs, setAnimationCurrentTimeMs]);

    const activeAnimation = animations.find((a) => a.id === selectedAnimId) ?? null;
    const activeKeyframes = useMemo(
        () => (activeAnimation ? getNormalizedKeyframes(activeAnimation) : []),
        [activeAnimation]
    );
    const activeKeyframe =
        activeKeyframes.find((kf) => kf.id === selectedKeyframeId) ?? activeKeyframes[0] ?? null;

    const handleAddAnimation = useCallback(() => {
        if (!selectedNode) {
            return;
        }
        const newId = `anim_${Date.now().toString(36)}`;
        const newAnim: AnimationDefinition = {
            id: newId,
            trigger: "on_mount",
            property: "opacity",
            from_value: 0,
            to_value: 1,
            duration_ms: 600,
            delay_ms: 0,
            curve: "ease_in_out",
            loop_mode: "once",
            keyframes: [
                { id: "kf_start", time_ms: 0, value: 0, easing: "ease_in_out" },
                { id: "kf_end", time_ms: 600, value: 1, easing: "ease_in_out" },
            ],
        };

        executeNodeMutation(`Add animation to #${selectedNode.id}`, (root: WidgetNode) => {
            return updateNodeProperty(root, selectedNode.id, (node: WidgetNode) => ({
                ...node,
                animations: [...(node.animations ?? []), newAnim],
            }));
        });
        setSelectedAnimId(newId);
        setSelectedKeyframeId("kf_start");
    }, [selectedNode, executeNodeMutation]);

    const handleUpdateAnimation = useCallback(
        (updated: AnimationDefinition) => {
            if (!selectedNode) {
                return;
            }
            executeNodeMutation(`Update animation ${updated.id}`, (root: WidgetNode) => {
                return updateNodeProperty(root, selectedNode.id, (node: WidgetNode) => ({
                    ...node,
                    animations: (node.animations ?? []).map((a: AnimationDefinition) =>
                        a.id === updated.id ? updated : a
                    ),
                }));
            });
        },
        [selectedNode, executeNodeMutation]
    );

    const handleDeleteAnimation = useCallback(
        (animId: string) => {
            if (!selectedNode) {
                return;
            }
            executeNodeMutation(`Remove animation ${animId}`, (root: WidgetNode) => {
                return updateNodeProperty(root, selectedNode.id, (node: WidgetNode) => ({
                    ...node,
                    animations: (node.animations ?? []).filter((a: AnimationDefinition) => a.id !== animId),
                }));
            });
            if (selectedAnimId === animId) {
                setSelectedAnimId(null);
            }
        },
        [selectedNode, selectedAnimId, executeNodeMutation]
    );

    const clientXToTimeMs = useCallback(
        (clientX: number): number => {
            const el = rulerRef.current;
            if (!el) return 0;
            const rect = el.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
            return Math.round((ratio * timelineMaxMs) / 10) * 10;
        },
        [timelineMaxMs]
    );

    const handleRulerPointerDown = useCallback(
        (e: React.PointerEvent) => {
            e.preventDefault();
            setAnimationIsPlaying(false);
            setAnimationPreviewActive(true);
            setAnimationCurrentTimeMs(clientXToTimeMs(e.clientX));
            setDraggingScrubber(true);
        },
        [clientXToTimeMs, setAnimationCurrentTimeMs, setAnimationIsPlaying, setAnimationPreviewActive]
    );

    const handleContainerPointerMove = useCallback(
        (clientX: number) => {
            if (draggingScrubber) {
                setAnimationCurrentTimeMs(clientXToTimeMs(clientX));
            } else if (draggingKfRef.current && selectedNode) {
                const activeKf = draggingKfRef.current;
                const targetAnim = animations.find((a) => a.id === activeKf.animId);
                if (!targetAnim) return;
                const delay = targetAnim.delay_ms ?? 0;
                const localMs = Math.max(0, clientXToTimeMs(clientX) - delay);
                setDraggingKf((prev) =>
                    prev ? { ...prev, previewTimeMs: localMs } : null
                );
            }
        },
        [draggingScrubber, selectedNode, animations, clientXToTimeMs, setAnimationCurrentTimeMs]
    );

    const handleContainerPointerUp = useCallback(() => {
        const finalKf = draggingKfRef.current;
        if (finalKf && selectedNode) {
            const targetAnim = animations.find((a) => a.id === finalKf.animId);
            if (targetAnim) {
                handleUpdateAnimation(
                    moveKeyframeInAnimation(
                        targetAnim,
                        finalKf.keyframeId,
                        finalKf.previewTimeMs
                    )
                );
            }
        }
        setDraggingScrubber(false);
        setDraggingKf(null);
    }, [selectedNode, animations, handleUpdateAnimation]);

    useEffect(() => {
        if (!draggingScrubber && !draggingKf) {
            return;
        }
        const onWindowMove = (e: PointerEvent) => {
            handleContainerPointerMove(e.clientX);
        };
        const onWindowUp = () => {
            handleContainerPointerUp();
        };
        window.addEventListener("pointermove", onWindowMove);
        window.addEventListener("pointerup", onWindowUp);
        return () => {
            window.removeEventListener("pointermove", onWindowMove);
            window.removeEventListener("pointerup", onWindowUp);
        };
    }, [draggingScrubber, draggingKf, handleContainerPointerMove, handleContainerPointerUp]);

    if (!isAnimationTimelineOpen) {
        return null;
    }

    const tickMarks = [0, 0.25, 0.5, 0.75, 1].map((pct) => Math.round(pct * timelineMaxMs));

    return (
        <div
            className="h-72 border-t border-zinc-800 bg-zinc-950 flex flex-col shrink-0 overflow-hidden font-sans text-xs select-none shadow-2xl z-20"
        >
            <header className="h-9 px-3 bg-zinc-900/95 border-b border-zinc-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                    <span className="text-sm">⏱️</span>
                    <span className="font-semibold text-zinc-200">Animation Timeline</span>
                    {selectedNode ? (
                        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                            <span className="text-xs">{getWidgetTypeIcon(selectedNode.widget_type)}</span>
                            <span className="font-mono text-[11px] text-zinc-300">#{selectedNode.id}</span>
                            <span className="text-[10px] text-zinc-500">({getWidgetTypeLabel(selectedNode.widget_type)})</span>
                        </div>
                    ) : (
                        <span className="text-zinc-500 italic text-[11px]">Select a widget on canvas</span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setAnimationPreviewActive(!animationPreviewActive)}
                        className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                            animationPreviewActive
                                ? "bg-emerald-600/20 border-emerald-500/50 text-emerald-300"
                                : "bg-zinc-800 border-zinc-700 text-zinc-400"
                        }`}
                        title="Preview animation directly on canvas without mutating layout"
                    >
                        {animationPreviewActive ? "Canvas Preview: ON" : "Canvas Preview: OFF"}
                    </button>

                    <button
                        type="button"
                        onClick={() => setAnimationIsPlaying(!animationIsPlaying)}
                        title="Play or pause the animation preview timeline"
                        className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                            animationIsPlaying
                                ? "bg-amber-600 text-white"
                                : "bg-blue-600 hover:bg-blue-500 text-white"
                        }`}
                    >
                        <span>{animationIsPlaying ? "⏸ Pause" : "▶ Play"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={resetAnimationPlayback}
                        title="Reset playhead to 0ms and stop playback"
                        className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] whitespace-nowrap shrink-0"
                    >
                        ↺ Reset
                    </button>

                    <select
                        value={timelineMaxMs}
                        onChange={(e) => setTimelineMaxMs(Number(e.target.value))}
                        title="Adjust visible timeline duration range"
                        className="h-6 px-1.5 rounded bg-zinc-950 border border-zinc-800 font-mono text-[10px] text-zinc-300 outline-none shrink-0"
                    >
                        <option value={1000}>1000ms</option>
                        <option value={1500}>1500ms</option>
                        <option value={3000}>3000ms</option>
                        <option value={5000}>5000ms</option>
                    </select>

                    <span className="font-mono text-blue-300 text-[11px] min-w-[56px] text-right whitespace-nowrap shrink-0">
                        {animationCurrentTimeMs}ms
                    </span>

                    <DocsLinkButton
                        url={DOCS_URLS.workflowTimeline}
                        tooltip="Open Animation Timeline documentation in browser"
                    />

                    <button
                        type="button"
                        onClick={() => {
                            resetAnimationPlayback();
                            setIsAnimationTimelineOpen(false);
                        }}
                        className="p-1 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded ml-1 shrink-0"
                        title="Close Timeline"
                        aria-label="Close Animation Timeline"
                    >
                        ✕
                    </button>
                </div>
            </header>

            <div className="flex-1 flex overflow-hidden">
                <div className="w-52 border-r border-zinc-800 bg-zinc-900/40 p-2 flex flex-col justify-between shrink-0 overflow-y-auto">
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
                                Tracks ({animations.length})
                            </span>
                            <button
                                type="button"
                                disabled={!selectedNode}
                                onClick={handleAddAnimation}
                                title="Add a new keyframed animation track to the selected widget"
                                className="px-1.5 py-0.5 rounded bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 text-[10px] font-medium disabled:opacity-40 whitespace-nowrap"
                            >
                                + Track
                            </button>
                        </div>

                        {animations.map((anim) => (
                            <div
                                key={anim.id}
                                onClick={() => {
                                    setSelectedAnimId(anim.id);
                                    const kfs = getNormalizedKeyframes(anim);
                                    setSelectedKeyframeId(kfs[0]?.id ?? null);
                                }}
                                className={`px-2 py-1.5 rounded-lg flex items-center justify-between cursor-pointer transition-colors ${
                                    selectedAnimId === anim.id
                                        ? "bg-blue-600/20 border border-blue-500/40 text-blue-200"
                                        : "hover:bg-zinc-800/60 text-zinc-400"
                                }`}
                            >
                                <div className="truncate">
                                    <div className="font-medium text-[11px] text-zinc-200 truncate">
                                        {anim.property}
                                    </div>
                                    <div className="text-[9px] font-mono text-zinc-500">
                                        {anim.trigger} • {anim.duration_ms}ms
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteAnimation(anim.id);
                                    }}
                                    className="text-zinc-500 hover:text-rose-400 text-xs px-1"
                                >
                                    ✕
                                </button>
                            </div>
                        ))}

                        {animations.length === 0 && (
                            <div className="p-3 text-center text-zinc-500 italic text-[11px]">
                                Add an animation track to animate this widget.
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex-1 flex flex-col overflow-hidden border-r border-zinc-800 px-2">
                    <div
                        ref={rulerRef}
                        onPointerDown={handleRulerPointerDown}
                        className="h-7 bg-zinc-900 border-b border-zinc-800 relative cursor-ew-resize shrink-0"
                    >
                        {tickMarks.map((ms) => {
                            const pct = (ms / timelineMaxMs) * 100;
                            return (
                                <div
                                    key={ms}
                                    style={{ left: `${pct}%` }}
                                    className="absolute top-0 bottom-0 border-l border-zinc-700/80 pl-1 flex items-center pointer-events-none"
                                >
                                    <span className="text-[9px] font-mono text-zinc-500">{ms}ms</span>
                                </div>
                            );
                        })}
                        <div
                            style={{
                                left: `${Math.min(100, Math.max(0, (animationCurrentTimeMs / timelineMaxMs) * 100))}%`,
                            }}
                            className="absolute top-0 bottom-0 w-0.5 bg-rose-500 pointer-events-none z-20"
                        >
                            <div className="w-2.5 h-2.5 -ml-[4px] bg-rose-500 rotate-45" />
                        </div>
                    </div>

                    <div className="flex-1 relative overflow-y-auto py-2 space-y-2 bg-zinc-950">
                        <div
                            style={{
                                left: `${Math.min(100, Math.max(0, (animationCurrentTimeMs / timelineMaxMs) * 100))}%`,
                            }}
                            className="absolute top-0 bottom-0 w-px bg-rose-500/50 pointer-events-none z-10"
                        />

                        {animations.map((anim) => {
                            const delay = anim.delay_ms ?? 0;
                            const kfs = getNormalizedKeyframes(anim);
                            const startPct = Math.min(100, (delay / timelineMaxMs) * 100);
                            const durPct = Math.min(
                                100 - startPct,
                                ((anim.duration_ms || 0) / timelineMaxMs) * 100
                            );
                            const isActiveTrack = anim.id === selectedAnimId;

                            return (
                                <div
                                    key={anim.id}
                                    onClick={() => setSelectedAnimId(anim.id)}
                                    onDoubleClick={(e) => {
                                        const beforeIds = new Set(getNormalizedKeyframes(anim).map((k) => k.id));
                                        const clickMs = Math.max(0, clientXToTimeMs(e.clientX) - delay);
                                        const nextAnim = addKeyframeToAnimation(anim, clickMs);
                                        handleUpdateAnimation(nextAnim);
                                        const added = getNormalizedKeyframes(nextAnim).find((k) => !beforeIds.has(k.id));
                                        if (added) {
                                            setSelectedKeyframeId(added.id);
                                        }
                                    }}
                                    className={`h-8 rounded bg-zinc-900/70 border relative flex items-center ${
                                        isActiveTrack ? "border-blue-500/50" : "border-zinc-800/80"
                                    }`}
                                    title="Double-click lane to add a keyframe"
                                >
                                    {delay > 0 && (
                                        <div
                                            style={{ width: `${startPct}%` }}
                                            className="h-full bg-zinc-800/40 border-r border-dashed border-zinc-700"
                                        />
                                    )}
                                    <div
                                        style={{ left: `${startPct}%`, width: `${Math.max(2, durPct)}%` }}
                                        className="absolute h-3 rounded-full bg-blue-600/30 border border-blue-500/60"
                                    />
                                    {kfs.map((kf) => {
                                        const isDraggingThis =
                                            draggingKf?.animId === anim.id &&
                                            draggingKf.keyframeId === kf.id;
                                        const effectiveTimeMs = isDraggingThis
                                            ? draggingKf.previewTimeMs
                                            : kf.time_ms;
                                        const kfLeftPct = Math.min(
                                            99,
                                            Math.max(0, ((delay + effectiveTimeMs) / timelineMaxMs) * 100)
                                        );
                                        const isKfSelected = isActiveTrack && selectedKeyframeId === kf.id;
                                        return (
                                            <button
                                                key={kf.id}
                                                type="button"
                                                onPointerDown={(e) => {
                                                    e.stopPropagation();
                                                    setSelectedAnimId(anim.id);
                                                    setSelectedKeyframeId(kf.id);
                                                    setDraggingKf({
                                                        animId: anim.id,
                                                        keyframeId: kf.id,
                                                        previewTimeMs: kf.time_ms,
                                                    });
                                                }}
                                                style={{ left: `${kfLeftPct}%` }}
                                                className={`absolute -translate-x-1/2 w-3.5 h-3.5 rotate-45 border transition-transform z-20 cursor-ew-resize ${
                                                    isKfSelected
                                                        ? "bg-amber-400 border-white scale-110"
                                                        : "bg-blue-400 border-zinc-950 hover:scale-110"
                                                }`}
                                                title={`${effectiveTimeMs}ms: ${String(kf.value)}`}
                                            />
                                        );
                                    })}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {activeAnimation ? (
                    <div className="w-80 p-3 bg-zinc-900/40 overflow-y-auto space-y-2.5 shrink-0">
                        <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400">Property</label>
                                <select
                                    value={activeAnimation.property}
                                    onChange={(e) => {
                                        const prop = e.target.value as AnimatedProperty;
                                        const opt = PROPERTY_OPTIONS.find((o) => o.value === prop);
                                        const fromVal = opt?.defaultFrom ?? 0;
                                        const toVal = opt?.defaultTo ?? 1;
                                        handleUpdateAnimation({
                                            ...activeAnimation,
                                            property: prop,
                                            from_value: fromVal,
                                            to_value: toVal,
                                            keyframes: [
                                                { id: "kf_start", time_ms: 0, value: fromVal, easing: activeAnimation.curve },
                                                {
                                                    id: "kf_end",
                                                    time_ms: activeAnimation.duration_ms,
                                                    value: toVal,
                                                    easing: activeAnimation.curve,
                                                },
                                            ],
                                        });
                                    }}
                                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 text-zinc-200 text-[11px]"
                                >
                                    {PROPERTY_OPTIONS.map((p) => (
                                        <option key={p.value} value={p.value}>
                                            {p.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400">Trigger</label>
                                <select
                                    value={activeAnimation.trigger}
                                    onChange={(e) =>
                                        handleUpdateAnimation({
                                            ...activeAnimation,
                                            trigger: e.target.value as AnimationTrigger,
                                        })
                                    }
                                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 text-zinc-200 text-[11px]"
                                >
                                    {TRIGGER_OPTIONS.map((t) => (
                                        <option key={t.value} value={t.value}>
                                            {t.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400">Duration (ms)</label>
                                <input
                                    type="number"
                                    min={50}
                                    max={10000}
                                    step={50}
                                    value={activeAnimation.duration_ms}
                                    onChange={(e) =>
                                        handleUpdateAnimation({
                                            ...activeAnimation,
                                            duration_ms: Math.max(50, parseFloat(e.target.value) || 300),
                                        })
                                    }
                                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 font-mono text-[11px] text-zinc-200"
                                />
                            </div>

                            <div className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400">Delay (ms)</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={5000}
                                    step={25}
                                    value={activeAnimation.delay_ms ?? 0}
                                    onChange={(e) =>
                                        handleUpdateAnimation({
                                            ...activeAnimation,
                                            delay_ms: Math.max(0, parseFloat(e.target.value) || 0),
                                        })
                                    }
                                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 font-mono text-[11px] text-zinc-200"
                                />
                            </div>

                            <div className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400">Loop Mode</label>
                                <select
                                    value={activeAnimation.loop_mode ?? (activeAnimation.auto_reverse ? "ping_pong" : "once")}
                                    onChange={(e) =>
                                        handleUpdateAnimation({
                                            ...activeAnimation,
                                            loop_mode: e.target.value as AnimationLoopMode,
                                            auto_reverse: e.target.value === "ping_pong",
                                        })
                                    }
                                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 text-zinc-200 text-[11px]"
                                >
                                    {LOOP_OPTIONS.map((l) => (
                                        <option key={l.value} value={l.value}>
                                            {l.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-0.5">
                                <label className="text-[10px] text-zinc-400">Track Easing</label>
                                <select
                                    value={activeAnimation.curve}
                                    onChange={(e) =>
                                        handleUpdateAnimation({
                                            ...activeAnimation,
                                            curve: e.target.value as InterpolationCurve,
                                        })
                                    }
                                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 text-zinc-200 text-[11px]"
                                >
                                    {CURVE_OPTIONS.map((c) => (
                                        <option key={c.value} value={c.value}>
                                            {c.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {activeKeyframe && (
                            <div className="p-2 rounded-lg bg-zinc-950/80 border border-zinc-800 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                                        Keyframe ({activeKeyframe.time_ms}ms)
                                    </span>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const beforeIds = new Set(activeKeyframes.map((k) => k.id));
                                                const localMs = Math.max(
                                                    0,
                                                    animationCurrentTimeMs - (activeAnimation.delay_ms ?? 0)
                                                );
                                                const nextAnim = addKeyframeToAnimation(activeAnimation, localMs);
                                                handleUpdateAnimation(nextAnim);
                                                const added = getNormalizedKeyframes(nextAnim).find((k) => !beforeIds.has(k.id));
                                                if (added) {
                                                    setSelectedKeyframeId(added.id);
                                                }
                                            }}
                                            className="px-1.5 py-0.5 rounded bg-blue-600/30 hover:bg-blue-600/50 text-blue-200 text-[10px]"
                                        >
                                            + Keyframe
                                        </button>
                                        {activeKeyframes.length > 2 && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleUpdateAnimation(
                                                        deleteKeyframeFromAnimation(activeAnimation, activeKeyframe.id)
                                                    )
                                                }
                                                className="px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 text-[10px]"
                                            >
                                                Delete
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="grid grid-cols-3 gap-1.5">
                                    <div className="space-y-0.5">
                                        <label className="text-[9px] text-zinc-500">Time (ms)</label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={activeKeyframe.time_ms}
                                            onChange={(e) =>
                                                handleUpdateAnimation(
                                                    moveKeyframeInAnimation(
                                                        activeAnimation,
                                                        activeKeyframe.id,
                                                        parseFloat(e.target.value) || 0
                                                    )
                                                )
                                            }
                                            className="w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-200"
                                        />
                                    </div>

                                    <div className="space-y-0.5">
                                        <label className="text-[9px] text-zinc-500">Value</label>
                                        {activeAnimation.property === "background_color" ? (
                                            <input
                                                type="color"
                                                value={String(activeKeyframe.value || "#3b82f6")}
                                                onChange={(e) =>
                                                    handleUpdateAnimation(
                                                        updateKeyframeInAnimation(
                                                            activeAnimation,
                                                            activeKeyframe.id,
                                                            { value: e.target.value }
                                                        )
                                                    )
                                                }
                                                className="w-full h-6 bg-zinc-900 border border-zinc-700 rounded cursor-pointer"
                                            />
                                        ) : (
                                            <input
                                                type="number"
                                                step={0.05}
                                                value={Number(activeKeyframe.value) || 0}
                                                onChange={(e) =>
                                                    handleUpdateAnimation(
                                                        updateKeyframeInAnimation(
                                                            activeAnimation,
                                                            activeKeyframe.id,
                                                            { value: parseFloat(e.target.value) || 0 }
                                                        )
                                                    )
                                                }
                                                className="w-full bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-200"
                                            />
                                        )}
                                    </div>

                                    <div className="space-y-0.5">
                                        <label className="text-[9px] text-zinc-500">Easing</label>
                                        <select
                                            value={activeKeyframe.easing ?? activeAnimation.curve}
                                            onChange={(e) =>
                                                handleUpdateAnimation(
                                                    updateKeyframeInAnimation(
                                                        activeAnimation,
                                                        activeKeyframe.id,
                                                        { easing: e.target.value as InterpolationCurve }
                                                    )
                                                )
                                            }
                                            className="w-full bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-[10px] text-zinc-200"
                                        >
                                            {CURVE_OPTIONS.map((c) => (
                                                <option key={c.value} value={c.value}>
                                                    {c.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="w-80 p-4 flex items-center justify-center text-zinc-500 italic text-[11px] shrink-0">
                        Select or add a track to edit keyframes & easing.
                    </div>
                )}
            </div>
        </div>
    );
};
