import { FC, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WidgetType } from "@ruxel/shared-types";
import { useEditorStore } from "../state/editorStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import {
    addScreen,
    deleteScreen,
    extractStoryboardGraph,
    getPreviewFlowState,
    linkWidgetToPop,
    linkWidgetToScreen,
    setActiveScreen,
    unlinkWidgetTransition,
    updateScreenMeta,
} from "../utils/storyboard";
import { getWidgetTypeLabel } from "../utils/widgetFactory";

interface StoryboardViewProps {
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

interface Point {
    readonly x: number;
    readonly y: number;
}

export const StoryboardView: FC<StoryboardViewProps> = ({ onDocumentChange }) => {
    const document = useEditorStore((state) => state.document);
    const setWorkspaceTab = useEditorStore((state) => state.setWorkspaceTab);
    const isPrototypePreview = useEditorStore((state) => state.isPrototypePreview);
    const setIsPrototypePreview = useEditorStore((state) => state.setIsPrototypePreview);
    const setUiNotice = useEditorStore((state) => state.setUiNotice);
    const { executeDocumentMutation } = useDocumentMutation(onDocumentChange);

    const [newScreenName, setNewScreenName] = useState("");
    const [newScreenRoute, setNewScreenRoute] = useState("");
    const [cardCenters, setCardCenters] = useState<Record<string, { left: Point; right: Point }>>({});

    const boardRef = useRef<HTMLDivElement>(null);
    const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

    const graph = useMemo(
        () => (document ? extractStoryboardGraph(document) : null),
        [document]
    );

    const measureCards = useCallback(() => {
        const board = boardRef.current;
        if (!board) return;
        const boardRect = board.getBoundingClientRect();
        const next: Record<string, { left: Point; right: Point }> = {};
        cardRefs.current.forEach((el, id) => {
            const rect = el.getBoundingClientRect();
            const midY = rect.top - boardRect.top + board.scrollTop + rect.height / 2;
            next[id] = {
                left: { x: rect.left - boardRect.left + board.scrollLeft, y: midY },
                right: { x: rect.right - boardRect.left + board.scrollLeft, y: midY },
            };
        });
        setCardCenters(next);
    }, []);

    useLayoutEffect(() => {
        measureCards();
    }, [graph, measureCards]);

    useEffect(() => {
        const board = boardRef.current;
        const observer =
            board && typeof ResizeObserver !== "undefined"
                ? new ResizeObserver(() => measureCards())
                : null;
        if (observer && board) {
            observer.observe(board);
        }
        window.addEventListener("resize", measureCards);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", measureCards);
        };
    }, [measureCards]);

    if (!document || !graph) {
        return null;
    }

    const handleAddScreen = () => {
        const name = newScreenName.trim() || `Screen ${graph.screens.length + 1}`;
        executeDocumentMutation(`Add screen ${name}`, (doc) => addScreen(doc, name, newScreenRoute).doc);
        setNewScreenName("");
        setNewScreenRoute("");
    };

    const previewFlowState = getPreviewFlowState(document);
    const handleTogglePreviewFlow = () => {
        if (!isPrototypePreview) {
            setIsPrototypePreview(true);
            setWorkspaceTab("canvas");
            if (previewFlowState.hint) {
                setUiNotice({ type: "info", message: previewFlowState.hint });
            }
        } else {
            setIsPrototypePreview(false);
        }
    };

    return (
        <div className="flex-1 flex flex-col bg-zinc-950 overflow-hidden select-none">
            <header className="px-4 py-2 border-b border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-100">Storyboard &amp; Route Map</span>
                    <span className="text-[10px] font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                        {graph.screens.length} screen(s) · {graph.edges.length} transition(s)
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <input
                        type="text"
                        value={newScreenName}
                        onChange={(e) => setNewScreenName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddScreen();
                            }
                        }}
                        placeholder="Screen name (e.g. Settings)"
                        className="px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 w-40 focus:outline-none focus:border-blue-500"
                    />
                    <input
                        type="text"
                        value={newScreenRoute}
                        onChange={(e) => setNewScreenRoute(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddScreen();
                            }
                        }}
                        placeholder="/settings"
                        className="px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-xs font-mono text-zinc-200 w-28 focus:outline-none focus:border-blue-500"
                    />
                    <button
                        type="button"
                        onClick={handleAddScreen}
                        className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                    >
                        + Add Screen
                    </button>
                    <button
                        type="button"
                        data-testid="storyboard-preview-flow-btn"
                        onClick={handleTogglePreviewFlow}
                        className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                            isPrototypePreview
                                ? "bg-emerald-600 border-emerald-400 text-white"
                                : "bg-zinc-950 hover:bg-zinc-800 border-zinc-600 text-zinc-100"
                        }`}
                    >
                        {isPrototypePreview ? "■ Stop Flow" : "▶ Preview Flow"}
                    </button>
                </div>
            </header>

            <div
                ref={boardRef}
                className="flex-1 overflow-auto relative p-8"
                onScroll={measureCards}
            >
                <svg className="absolute inset-0 w-full h-full pointer-events-none z-0">
                    <defs>
                        <marker
                            id="storyboard-arrow"
                            markerWidth="8"
                            markerHeight="8"
                            refX="7"
                            refY="4"
                            orient="auto"
                        >
                            <path d="M0,0 L8,4 L0,8 Z" fill="#60a5fa" />
                        </marker>
                    </defs>
                    {graph.edges.map((edge, index) => {
                        const from = cardCenters[edge.sourceScreenId]?.right;
                        const to = cardCenters[edge.targetScreenId]?.left;
                        if (!from || !to) return null;
                        const offset = (index % 3) * 14 - 14;
                        const dx = Math.max(60, Math.abs(to.x - from.x) * 0.45);
                        const d = `M ${from.x} ${from.y + offset} C ${from.x + dx} ${from.y + offset}, ${to.x - dx} ${to.y + offset}, ${to.x} ${to.y + offset}`;
                        return (
                            <path
                                key={edge.id}
                                d={d}
                                fill="none"
                                stroke={edge.mode === "push" ? "#a78bfa" : "#60a5fa"}
                                strokeWidth={2}
                                markerEnd="url(#storyboard-arrow)"
                                opacity={0.85}
                            />
                        );
                    })}
                </svg>

                <div className="relative z-10 flex flex-wrap gap-8 items-start">
                    {graph.screens.map((screen) => {
                        const isActive = screen.id === graph.activeScreenId;
                        const triggers = graph.triggersByScreen[screen.id] ?? [];
                        return (
                            <div
                                key={screen.id}
                                ref={(el) => {
                                    if (el) {
                                        cardRefs.current.set(screen.id, el);
                                    } else {
                                        cardRefs.current.delete(screen.id);
                                    }
                                }}
                                onDoubleClick={() => {
                                    executeDocumentMutation(`Switch to screen ${screen.name}`, (doc) =>
                                        setActiveScreen(doc, screen.id)
                                    );
                                    setWorkspaceTab("canvas");
                                }}
                                className={`w-72 rounded-xl border bg-zinc-900 shadow-xl overflow-hidden transition-colors ${
                                    isActive
                                        ? "border-blue-500 ring-1 ring-blue-500/40"
                                        : "border-zinc-700 hover:border-zinc-500"
                                }`}
                            >
                                <div className="px-3 py-2 bg-zinc-950/90 border-b border-zinc-800 flex items-center justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                        <input
                                            type="text"
                                            value={screen.name}
                                            onChange={(e) =>
                                                executeDocumentMutation(`Rename screen ${screen.id}`, (doc) =>
                                                    updateScreenMeta(doc, screen.id, {
                                                        name: e.target.value,
                                                    })
                                                )
                                            }
                                            className="w-full bg-transparent text-xs font-semibold text-zinc-100 focus:outline-none focus:bg-zinc-900 rounded px-1"
                                        />
                                        <input
                                            type="text"
                                            value={screen.route}
                                            onChange={(e) =>
                                                executeDocumentMutation(`Update route ${screen.id}`, (doc) =>
                                                    updateScreenMeta(doc, screen.id, {
                                                        route: e.target.value,
                                                    })
                                                )
                                            }
                                            className="w-full bg-transparent text-[10px] font-mono text-blue-300 focus:outline-none focus:bg-zinc-900 rounded px-1"
                                        />
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                executeDocumentMutation(`Edit screen ${screen.name}`, (doc) =>
                                                    setActiveScreen(doc, screen.id)
                                                );
                                                setWorkspaceTab("canvas");
                                            }}
                                            className="px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/40 text-blue-300 text-[10px] font-medium"
                                        >
                                            Edit
                                        </button>
                                        {graph.screens.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    executeDocumentMutation(`Delete screen ${screen.id}`, (doc) =>
                                                        deleteScreen(doc, screen.id)
                                                    )
                                                }
                                                className="px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 text-[10px]"
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="p-3 space-y-2">
                                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                                        <span>Triggers ({triggers.length})</span>
                                        <span>{isActive ? "active" : "double-click to edit"}</span>
                                    </div>

                                    {triggers.length === 0 ? (
                                        <div className="text-[11px] text-zinc-500 italic py-2">
                                            Add buttons or nav items on this screen to wire transitions.
                                        </div>
                                    ) : (
                                        <div className="space-y-1.5">
                                            {triggers.map((trigger) => {
                                                const currentTarget =
                                                    trigger.action && trigger.action.kind !== "pop"
                                                        ? `${trigger.action.kind}:${trigger.action.target}`
                                                        : trigger.action?.kind === "pop"
                                                        ? "pop"
                                                        : "";
                                                return (
                                                    <div
                                                        key={`${screen.id}-${trigger.widgetId}`}
                                                        className="p-1.5 rounded bg-zinc-950 border border-zinc-800 space-y-1"
                                                    >
                                                        <div className="flex items-center justify-between gap-1.5 text-[11px]">
                                                            <div className="flex items-center gap-1.5 min-w-0">
                                                                <span
                                                                    className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold border shrink-0 ${
                                                                        trigger.widgetType === "button"
                                                                            ? "bg-blue-600/25 border-blue-500/50 text-blue-200"
                                                                            : trigger.widgetType === "menu_item"
                                                                            ? "bg-indigo-600/25 border-indigo-500/50 text-indigo-200"
                                                                            : "bg-zinc-800 border-zinc-600 text-zinc-200"
                                                                    }`}
                                                                >
                                                                    {getWidgetTypeLabel(trigger.widgetType as WidgetType)}
                                                                </span>
                                                                <span className="text-zinc-100 truncate">
                                                                    {trigger.label}
                                                                </span>
                                                            </div>
                                                            <span className="text-[9px] font-mono text-zinc-400 shrink-0">
                                                                #{trigger.widgetId}
                                                            </span>
                                                        </div>
                                                        <select
                                                            value={currentTarget}
                                                            onChange={(e) => {
                                                                const val = e.target.value;
                                                                if (!val) {
                                                                    executeDocumentMutation(
                                                                        `Unlink ${trigger.widgetId}`,
                                                                        (doc) =>
                                                                            unlinkWidgetTransition(
                                                                                doc,
                                                                                screen.id,
                                                                                trigger.widgetId,
                                                                                trigger.eventKey
                                                                            )
                                                                    );
                                                                } else if (val === "pop") {
                                                                    executeDocumentMutation(
                                                                        `Link ${trigger.widgetId} to pop`,
                                                                        (doc) =>
                                                                            linkWidgetToPop(
                                                                                doc,
                                                                                screen.id,
                                                                                trigger.widgetId,
                                                                                trigger.eventKey
                                                                            )
                                                                    );
                                                                } else if (val.startsWith("navigate:")) {
                                                                    const targetId = val.slice("navigate:".length);
                                                                    executeDocumentMutation(
                                                                        `Link ${trigger.widgetId} to ${targetId}`,
                                                                        (doc) =>
                                                                            linkWidgetToScreen(
                                                                                doc,
                                                                                screen.id,
                                                                                trigger.widgetId,
                                                                                targetId,
                                                                                trigger.eventKey,
                                                                                "navigate"
                                                                            )
                                                                    );
                                                                } else if (val.startsWith("push:")) {
                                                                    const targetId = val.slice("push:".length);
                                                                    executeDocumentMutation(
                                                                        `Push ${trigger.widgetId} to ${targetId}`,
                                                                        (doc) =>
                                                                            linkWidgetToScreen(
                                                                                doc,
                                                                                screen.id,
                                                                                trigger.widgetId,
                                                                                targetId,
                                                                                trigger.eventKey,
                                                                                "push"
                                                                            )
                                                                    );
                                                                }
                                                            }}
                                                            className="w-full px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-mono text-zinc-200 focus:outline-none focus:border-blue-500"
                                                        >
                                                            <option value="">No transition</option>
                                                            <option value="pop">← Pop / Back</option>
                                                            {graph.screens
                                                                .filter((s) => s.id !== screen.id)
                                                                .map((target) => (
                                                                    <option
                                                                        key={`nav-${target.id}`}
                                                                        value={`navigate:${target.id}`}
                                                                    >
                                                                        → Navigate to {target.name} ({target.route})
                                                                    </option>
                                                                ))}
                                                            {graph.screens
                                                                .filter((s) => s.id !== screen.id)
                                                                .map((target) => (
                                                                    <option
                                                                        key={`push-${target.id}`}
                                                                        value={`push:${target.id}`}
                                                                    >
                                                                        ↳ Push {target.name} ({target.route})
                                                                    </option>
                                                                ))}
                                                        </select>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};
