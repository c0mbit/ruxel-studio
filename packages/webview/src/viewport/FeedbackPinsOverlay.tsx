import { FC, useEffect, useMemo, useRef, useState } from "react";
import {
    type CanvasAnnotation,
    type RuxDocument,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import { useEditorStore } from "../state/editorStore";
import { useViewportStore } from "../state/viewportStore";
import {
    ANNOTATION_CATEGORIES,
    addCanvasAnnotation,
    buildClientAgentFeedbackPrompt,
    getActiveAnnotations,
    removeCanvasAnnotation,
    toggleAnnotationResolved,
    updateCanvasAnnotation,
} from "../utils/agentExport";
import { copyTextWithFallback } from "../utils/clipboard";
import { rectToScreen } from "./geometry";
import {
    Z_INDEX_PIN_MARKERS,
    Z_INDEX_PIN_POPOVER,
    computeClampedPopoverPosition,
} from "./layers";

interface FeedbackPinsOverlayProps {
    readonly document: RuxDocument;
    readonly containerSize: { readonly width: number; readonly height: number };
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

const POPOVER_WIDTH = 308;
const POPOVER_HEIGHT = 360;

export const FeedbackPinsOverlay: FC<FeedbackPinsOverlayProps> = ({
    document,
    containerSize,
    onDocumentChange,
}) => {
    const camera = useViewportStore((state) => state.camera);
    const nodeBounds = useViewportStore((state) => state.nodeBounds);
    const activeAnnotationWidgetId = useEditorStore(
        (state) => state.activeAnnotationWidgetId
    );
    const setActiveAnnotationWidgetId = useEditorStore(
        (state) => state.setActiveAnnotationWidgetId
    );
    const setSelectedNodeId = useEditorStore((state) => state.setSelectedNodeId);
    const targetFramework = useEditorStore((state) => state.targetFramework);
    const daemonStatus = useEditorStore((state) => state.daemonStatus);
    const setUiNotice = useEditorStore((state) => state.setUiNotice);

    const { executeDocumentMutation } = useDocumentMutation(onDocumentChange);
    const { sendCopyAgentFeedbackPrompt } = useExtensionIpc();

    const [newPinNote, setNewPinNote] = useState("");
    const [newPinCategory, setNewPinCategory] = useState<string>("layout");
    const [confirmationText, setConfirmationText] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (confirmTimerRef.current) {
                clearTimeout(confirmTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (activeAnnotationWidgetId) {
            const timer = setTimeout(() => {
                inputRef.current?.focus();
            }, 0);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [activeAnnotationWidgetId]);

    const annotationsByWidget = useMemo(() => {
        const grouped = new Map<string, CanvasAnnotation[]>();
        for (const pin of document.annotations ?? []) {
            const list = grouped.get(pin.widget_id);
            if (list) {
                list.push(pin);
            } else {
                grouped.set(pin.widget_id, [pin]);
            }
        }
        return grouped;
    }, [document.annotations]);

    const totalActivePins = useMemo(
        () => getActiveAnnotations(document).length,
        [document]
    );

    const activeWidgetPins = useMemo(
        () =>
            activeAnnotationWidgetId
                ? annotationsByWidget.get(activeAnnotationWidgetId) ?? []
                : [],
        [activeAnnotationWidgetId, annotationsByWidget]
    );

    const activeWidgetUnresolvedCount = useMemo(
        () => activeWidgetPins.filter((pin) => !pin.resolved).length,
        [activeWidgetPins]
    );

    const popoverPosition = useMemo(() => {
        if (!activeAnnotationWidgetId) {
            return null;
        }
        const bounds = nodeBounds.get(activeAnnotationWidgetId);
        const anchorRect = bounds ? rectToScreen(bounds.rect, camera) : null;
        return computeClampedPopoverPosition({
            anchorRect,
            viewportWidth: containerSize.width,
            viewportHeight: containerSize.height,
            popoverWidth: POPOVER_WIDTH,
            popoverHeight: POPOVER_HEIGHT,
            margin: 10,
        });
    }, [activeAnnotationWidgetId, nodeBounds, camera, containerSize.width, containerSize.height]);

    const showConfirmation = (message: string) => {
        setConfirmationText(message);
        if (confirmTimerRef.current) {
            clearTimeout(confirmTimerRef.current);
        }
        confirmTimerRef.current = setTimeout(() => {
            confirmTimerRef.current = null;
            setConfirmationText(null);
        }, 2500);
    };

    const handleAddPin = () => {
        if (!activeAnnotationWidgetId) {
            return;
        }
        const trimmed = newPinNote.trim();
        if (!trimmed) {
            return;
        }
        executeDocumentMutation(`Add pin to ${activeAnnotationWidgetId}`, (doc) =>
            addCanvasAnnotation(doc, activeAnnotationWidgetId, trimmed, newPinCategory)
        );
        setNewPinNote("");
        showConfirmation("Pin added");
        setUiNotice({
            type: "success",
            message: `Added feedback pin to #${activeAnnotationWidgetId}.`,
        });
    };

    const handleCopyAgentPrompt = async () => {
        if (totalActivePins === 0) {
            return;
        }
        if (daemonStatus === "connected") {
            sendCopyAgentFeedbackPrompt(serializeRuxDocument(document), targetFramework);
            showConfirmation(`Copied prompt (${totalActivePins})`);
            return;
        }
        const prompt = buildClientAgentFeedbackPrompt(document, targetFramework);
        await copyTextWithFallback(prompt);
        showConfirmation(`Copied prompt (${totalActivePins})`);
        setUiNotice({
            type: "success",
            message: `Copied agent prompt with ${totalActivePins} feedback pin(s).`,
        });
    };

    return (
        <>
            <div
                className="absolute inset-0 pointer-events-none select-none"
                style={{ zIndex: Z_INDEX_PIN_MARKERS }}
            >
                {Array.from(annotationsByWidget.entries()).map(([widgetId, pins]) => {
                    const bounds = nodeBounds.get(widgetId);
                    if (!bounds) {
                        return null;
                    }
                    const screenRect = rectToScreen(bounds.rect, camera);
                    const unresolvedCount = pins.filter((pin) => !pin.resolved).length;
                    const badgeCount = unresolvedCount > 0 ? unresolvedCount : pins.length;
                    const isOpen = activeAnnotationWidgetId === widgetId;

                    return (
                        <button
                            key={widgetId}
                            type="button"
                            data-testid={`pin-marker-${widgetId}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                setSelectedNodeId(widgetId);
                                setActiveAnnotationWidgetId(isOpen ? null : widgetId);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            title={`${unresolvedCount} active / ${pins.length} total feedback pin(s) on #${widgetId}`}
                            style={{
                                left: `${Math.round(screenRect.x + screenRect.width - 10)}px`,
                                top: `${Math.round(screenRect.y - 10)}px`,
                                zIndex: Z_INDEX_PIN_MARKERS,
                            }}
                            className={`absolute pointer-events-auto px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold shadow-lg flex items-center gap-0.5 border transition-transform hover:scale-105 ${
                                unresolvedCount > 0
                                    ? "bg-amber-400 text-zinc-950 border-amber-100"
                                    : "bg-zinc-700 text-zinc-100 border-zinc-400"
                            }`}
                        >
                            <span>📌</span>
                            <span>{badgeCount}</span>
                        </button>
                    );
                })}
            </div>

            {activeAnnotationWidgetId && popoverPosition && (
                <div
                    role="dialog"
                    aria-label={`Feedback pins for ${activeAnnotationWidgetId}`}
                    data-testid={`pin-popover-${activeAnnotationWidgetId}`}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    style={{
                        zIndex: Z_INDEX_PIN_POPOVER,
                        left: `${popoverPosition.left}px`,
                        top: `${popoverPosition.top}px`,
                        width: `${POPOVER_WIDTH}px`,
                        maxHeight: `${Math.max(220, containerSize.height - 20)}px`,
                        backgroundColor: "#18181b",
                    }}
                    className="absolute rounded-xl border border-amber-400/80 shadow-[0_16px_48px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-xs text-zinc-100 pointer-events-auto"
                >
                    <div
                        style={{ backgroundColor: "#09090b" }}
                        className="px-3 py-2 border-b border-zinc-700 flex items-center justify-between gap-2 shrink-0"
                    >
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-[11px] text-amber-300 font-bold truncate">
                                📌 Feedback Pins (#{activeAnnotationWidgetId})
                            </span>
                            <span
                                data-testid="pin-popover-count"
                                className="px-1.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 text-amber-200 font-mono text-[10px] font-semibold shrink-0"
                            >
                                {activeWidgetUnresolvedCount} active
                            </span>
                        </div>
                        <button
                            type="button"
                            aria-label="Close feedback pins popover"
                            onClick={() => setActiveAnnotationWidgetId(null)}
                            className="w-6 h-6 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center text-sm font-bold shrink-0"
                        >
                            ×
                        </button>
                    </div>

                    <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
                        {activeWidgetPins.length > 0 ? (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                                {activeWidgetPins.map((pin) => (
                                    <div
                                        key={pin.id}
                                        style={{ backgroundColor: pin.resolved ? "#09090b" : "#27272a" }}
                                        className={`p-2 rounded-lg border space-y-1.5 ${
                                            pin.resolved
                                                ? "border-zinc-700 text-zinc-400"
                                                : "border-zinc-600 text-zinc-100"
                                        }`}
                                    >
                                        <input
                                            type="text"
                                            value={pin.note}
                                            onChange={(e) =>
                                                executeDocumentMutation(
                                                    `Edit pin ${pin.id}`,
                                                    (doc) =>
                                                        updateCanvasAnnotation(doc, pin.id, {
                                                            note: e.target.value,
                                                        })
                                                )
                                            }
                                            className={`w-full rounded px-2 py-1 text-[11px] bg-zinc-950 border border-zinc-600 text-zinc-100 focus:outline-none focus:border-amber-400 ${
                                                pin.resolved ? "line-through text-zinc-400" : ""
                                            }`}
                                        />
                                        <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
                                            <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-600 text-amber-300 font-semibold">
                                                {pin.category ?? "general"}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        executeDocumentMutation(
                                                            `Toggle pin ${pin.id}`,
                                                            (doc) =>
                                                                toggleAnnotationResolved(
                                                                    doc,
                                                                    pin.id
                                                                )
                                                        )
                                                    }
                                                    className="px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-700 border border-zinc-600 text-zinc-100"
                                                >
                                                    {pin.resolved ? "Reopen" : "Resolve"}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        executeDocumentMutation(
                                                            `Remove pin ${pin.id}`,
                                                            (doc) =>
                                                                removeCanvasAnnotation(doc, pin.id)
                                                        )
                                                    }
                                                    className="px-1.5 py-0.5 rounded bg-rose-950 hover:bg-rose-900 border border-rose-700 text-rose-200"
                                                >
                                                    Del
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="text-[11px] text-zinc-300 bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2">
                                No feedback pins on this widget yet. Add a note below for your AI agent.
                            </div>
                        )}

                        <div className="space-y-2 pt-2 border-t border-zinc-700">
                            <input
                                ref={inputRef}
                                type="text"
                                data-testid="pin-note-input"
                                value={newPinNote}
                                onChange={(e) => setNewPinNote(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleAddPin();
                                    } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        setActiveAnnotationWidgetId(null);
                                    }
                                }}
                                placeholder="Add note for AI agent... (Enter to add)"
                                className="w-full px-2.5 py-1.5 rounded-md bg-zinc-950 border border-zinc-500 text-xs text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-amber-400"
                            />
                            <div className="flex flex-wrap gap-1.5">
                                {ANNOTATION_CATEGORIES.map((cat) => (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setNewPinCategory(cat)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                                            newPinCategory === cat
                                                ? "bg-amber-400 border-amber-300 text-zinc-950 font-bold"
                                                : "bg-zinc-800 border-zinc-600 text-zinc-100 hover:bg-zinc-700 hover:border-zinc-400"
                                        }`}
                                    >
                                        {cat}
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                data-testid="add-feedback-pin-btn"
                                disabled={newPinNote.trim().length === 0}
                                onClick={handleAddPin}
                                className="w-full py-1.5 rounded-md bg-amber-400 hover:bg-amber-300 disabled:bg-amber-500/40 disabled:text-zinc-900/70 disabled:cursor-not-allowed text-zinc-950 font-bold text-xs transition-colors"
                            >
                                Add Feedback Pin
                            </button>

                            {confirmationText && (
                                <div
                                    role="status"
                                    data-testid="pin-confirmation"
                                    className="text-[11px] font-medium text-emerald-300 bg-emerald-950 border border-emerald-700 rounded-md px-2.5 py-1 text-center"
                                >
                                    {confirmationText}
                                </div>
                            )}

                            {totalActivePins > 0 && (
                                <button
                                    type="button"
                                    data-testid="pin-copy-agent-prompt-btn"
                                    onClick={() => {
                                        void handleCopyAgentPrompt();
                                    }}
                                    className="w-full py-1.5 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-amber-400/70 text-amber-200 font-semibold text-xs transition-colors"
                                >
                                    Copy Agent Prompt ({totalActivePins})
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};
