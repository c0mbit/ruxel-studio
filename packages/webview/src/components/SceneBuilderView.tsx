import { FC, useState, useCallback, useRef, useEffect } from "react";
import {
    type TargetFramework,
    DOCS_URLS,
    createBlankCanvasDocument,
    createDefaultStarterDocument,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { getActiveAnnotations } from "../utils/agentExport";
import {
    getEffectiveScreens,
    getPreviewFlowState,
    setActiveScreen,
} from "../utils/storyboard";
import { Z_INDEX_TOOLBAR } from "../viewport/layers";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { DocsLinkButton } from "./DocsLinkButton";
import { useEditorStore } from "../state/editorStore";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import { ViewportContainer } from "../viewport/ViewportContainer";
import { ComponentPalette } from "../panels/ComponentPalette";
import { HierarchyTree } from "../panels/HierarchyTree";
import { InspectorPanel } from "../panels/InspectorPanel";
import { AnimationTimeline } from "../panels/AnimationTimeline";
import { InteractionNodeEditor } from "../panels/InteractionNodeEditor";
import { StoryboardView } from "../panels/StoryboardView";

interface SceneBuilderViewProps {
    readonly onSelectNode?: (nodeId: string) => void;
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

const MIN_LEFT_WIDTH = 180;
const MAX_LEFT_WIDTH = 420;
const DEFAULT_LEFT_WIDTH = 250;

const MIN_RIGHT_WIDTH = 240;
const MAX_RIGHT_WIDTH = 480;
const DEFAULT_RIGHT_WIDTH = 300;

const MIN_LEFT_SPLIT_RATIO = 0.2;
const MAX_LEFT_SPLIT_RATIO = 0.8;
const DEFAULT_LEFT_SPLIT_RATIO = 0.5;

const ONBOARDING_FRAMEWORKS: readonly { readonly id: TargetFramework; readonly label: string }[] = [
    { id: "iced", label: "Iced" },
    { id: "egui", label: "egui" },
    { id: "slint", label: "Slint" },
    { id: "dioxus", label: "Dioxus" },
];

export const SceneBuilderView: FC<SceneBuilderViewProps> = ({
    onDocumentChange,
}) => {
    const document = useEditorStore((state) => state.document);
    const documentStatus = useEditorStore((state) => state.documentStatus);
    const parseError = useEditorStore((state) => state.parseError);
    const ipcConnectionTimedOut = useEditorStore((state) => state.ipcConnectionTimedOut);
    const defaultFramework = useEditorStore((state) => state.defaultFramework);
    const initializeNewDocument = useEditorStore((state) => state.initializeNewDocument);
    const setViewMode = useEditorStore((state) => state.setViewMode);
    const workspaceTab = useEditorStore((state) => state.workspaceTab);
    const setWorkspaceTab = useEditorStore((state) => state.setWorkspaceTab);
    const isPrototypePreview = useEditorStore((state) => state.isPrototypePreview);
    const setIsPrototypePreview = useEditorStore((state) => state.setIsPrototypePreview);
    const prototypeBackStack = useEditorStore((state) => state.prototypeBackStack);
    const popPrototypeScreen = useEditorStore((state) => state.popPrototypeScreen);
    const setIsAiPromptOpen = useEditorStore((state) => state.setIsAiPromptOpen);
    const setIsAgentExportOpen = useEditorStore((state) => state.setIsAgentExportOpen);
    const setIsQuickInsertOpen = useEditorStore((state) => state.setIsQuickInsertOpen);
    const isAnnotationMode = useEditorStore((state) => state.isAnnotationMode);
    const setIsAnnotationMode = useEditorStore((state) => state.setIsAnnotationMode);
    const setUiNotice = useEditorStore((state) => state.setUiNotice);
    const targetFramework = useEditorStore((state) => state.targetFramework);
    const {
        sendSwitchViewMode,
        sendRetryConnection,
        sendShowDaemonLogs,
        sendCopyAgentFeedbackPrompt,
    } = useExtensionIpc();
    const { executeDocumentMutation } = useDocumentMutation(onDocumentChange);
    const activePinCount = document ? getActiveAnnotations(document).length : 0;
    const screens = document ? getEffectiveScreens(document) : [];
    const previewFlowState = document ? getPreviewFlowState(document) : null;
    const activeScreenId =
        document?.active_screen && screens.some((s) => s.id === document.active_screen)
            ? document.active_screen
            : screens[0]?.id;
    const activeScreen = screens.find((s) => s.id === activeScreenId) ?? screens[0];

    const [starterFramework, setStarterFramework] = useState<TargetFramework>(defaultFramework);

    useEffect(() => {
        setStarterFramework(defaultFramework);
    }, [defaultFramework]);

    const [leftWidth, setLeftWidth] = useState(DEFAULT_LEFT_WIDTH);
    const [rightWidth, setRightWidth] = useState(DEFAULT_RIGHT_WIDTH);
    const [leftSplitRatio, setLeftSplitRatio] = useState(DEFAULT_LEFT_SPLIT_RATIO);
    const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
    const [isRightCollapsed, setIsRightCollapsed] = useState(false);

    const leftSidebarRef = useRef<HTMLDivElement>(null);
    const isDraggingLeftRef = useRef(false);
    const isDraggingRightRef = useRef(false);
    const isDraggingSplitRef = useRef(false);

    const handleLeftResizeStart = useCallback(
        (e: React.PointerEvent) => {
            e.preventDefault();
            isDraggingLeftRef.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
        },
        []
    );

    const handleRightResizeStart = useCallback(
        (e: React.PointerEvent) => {
            e.preventDefault();
            isDraggingRightRef.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
        },
        []
    );

    const handleSplitResizeStart = useCallback(
        (e: React.PointerEvent) => {
            e.preventDefault();
            isDraggingSplitRef.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
        },
        []
    );

    const handlePointerMove = useCallback((e: React.PointerEvent) => {
        if (isDraggingLeftRef.current) {
            const newWidth = Math.max(
                MIN_LEFT_WIDTH,
                Math.min(MAX_LEFT_WIDTH, e.clientX)
            );
            setLeftWidth(newWidth);
        } else if (isDraggingRightRef.current) {
            const newWidth = Math.max(
                MIN_RIGHT_WIDTH,
                Math.min(MAX_RIGHT_WIDTH, window.innerWidth - e.clientX)
            );
            setRightWidth(newWidth);
        } else if (isDraggingSplitRef.current && leftSidebarRef.current) {
            const rect = leftSidebarRef.current.getBoundingClientRect();
            const relativeY = e.clientY - rect.top;
            const newRatio = Math.max(
                MIN_LEFT_SPLIT_RATIO,
                Math.min(MAX_LEFT_SPLIT_RATIO, relativeY / rect.height)
            );
            setLeftSplitRatio(newRatio);
        }
    }, []);

    const handlePointerUp = useCallback((e: React.PointerEvent) => {
        const target = e.target as HTMLElement;
        const releaseIfCaptured = () => {
            if (typeof target.hasPointerCapture === "function" && target.hasPointerCapture(e.pointerId)) {
                target.releasePointerCapture(e.pointerId);
            }
        };
        if (isDraggingLeftRef.current) {
            isDraggingLeftRef.current = false;
            releaseIfCaptured();
        }
        if (isDraggingRightRef.current) {
            isDraggingRightRef.current = false;
            releaseIfCaptured();
        }
        if (isDraggingSplitRef.current) {
            isDraggingSplitRef.current = false;
            releaseIfCaptured();
        }
    }, []);

    const handleTogglePreviewFlow = useCallback(() => {
        if (!isPrototypePreview) {
            setIsPrototypePreview(true);
            setWorkspaceTab("canvas");
            if (previewFlowState?.hint) {
                setUiNotice({ type: "info", message: previewFlowState.hint });
            }
        } else {
            setIsPrototypePreview(false);
        }
    }, [isPrototypePreview, setIsPrototypePreview, setWorkspaceTab, previewFlowState, setUiNotice]);

    const handleStartWithTemplate = useCallback(() => {
        const starter = createDefaultStarterDocument(undefined, starterFramework);
        const serialized = initializeNewDocument(starter);
        onDocumentChange?.(serialized, "Created from Welcome Template");
    }, [starterFramework, initializeNewDocument, onDocumentChange]);

    const handleStartWithBlankCanvas = useCallback(() => {
        const blank = createBlankCanvasDocument(undefined, starterFramework);
        const serialized = initializeNewDocument(blank);
        onDocumentChange?.(serialized, "Created Blank Canvas");
    }, [starterFramework, initializeNewDocument, onDocumentChange]);

    const handleResetToDefault = useCallback(() => {
        const starter = createDefaultStarterDocument(undefined, starterFramework);
        const serialized = initializeNewDocument(starter);
        onDocumentChange?.(serialized, "Reset to Default Template");
    }, [starterFramework, initializeNewDocument, onDocumentChange]);

    const handleOpenCodeTab = useCallback(() => {
        setViewMode("text");
        sendSwitchViewMode("text");
    }, [setViewMode, sendSwitchViewMode]);

    if (!document) {
        if (documentStatus === "loading") {
            if (ipcConnectionTimedOut) {
                return (
                    <div className="flex-1 flex flex-col items-center justify-center bg-zinc-950 text-zinc-200 font-sans p-6 select-none">
                        <div className="max-w-md w-full bg-zinc-900 border border-amber-800/60 rounded-xl p-6 shadow-2xl text-center space-y-4">
                            <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto text-lg font-bold">
                                !
                            </div>
                            <div>
                                <h2 className="text-base font-semibold text-zinc-100">
                                    Extension Host Connection Timed Out
                                </h2>
                                <p className="text-xs text-zinc-400 mt-1">
                                    The editor webview did not receive the initial document payload from VS Code.
                                </p>
                            </div>
                            <div className="flex items-center justify-center gap-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={sendRetryConnection}
                                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
                                >
                                    Retry Connection
                                </button>
                                <button
                                    type="button"
                                    onClick={sendShowDaemonLogs}
                                    className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 transition-colors"
                                >
                                    Show Logs
                                </button>
                            </div>
                        </div>
                    </div>
                );
            }
            return (
                <div className="flex-1 flex flex-col items-center justify-center bg-zinc-950 text-zinc-400 font-sans p-6 select-none">
                    <div className="flex items-center gap-3 text-xs">
                        <span className="w-4 h-4 rounded-full border-2 border-zinc-700 border-t-blue-500 animate-spin" />
                        <span>Loading .rux document...</span>
                    </div>
                </div>
            );
        }

        if (documentStatus === "empty") {
            return (
                <div className="flex-1 flex flex-col items-center justify-center bg-zinc-950 text-zinc-200 font-sans p-6 select-none">
                    <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-xl p-6 shadow-2xl space-y-5">
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center font-bold text-lg shrink-0">
                                    +
                                </div>
                                <div className="min-w-0">
                                    <h2 className="text-base font-semibold text-zinc-100">
                                        New Ruxel Layout
                                    </h2>
                                    <p className="text-xs text-zinc-400">
                                        Choose a target framework and starting layout for this empty .rux file.
                                    </p>
                                </div>
                            </div>
                            <DocsLinkButton
                                url={DOCS_URLS.quickstart}
                                tooltip="Open the Ruxel Studio Quickstart Guide in browser"
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                                Target Framework
                            </label>
                            <div className="grid grid-cols-4 gap-2">
                                {ONBOARDING_FRAMEWORKS.map((fw) => (
                                    <button
                                        key={fw.id}
                                        type="button"
                                        onClick={() => setStarterFramework(fw.id)}
                                        title={`Initialize layout targeting ${fw.label} Rust UI framework`}
                                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                            starterFramework === fw.id
                                                ? "bg-blue-600/20 border-blue-500 text-blue-300"
                                                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                                        }`}
                                    >
                                        {fw.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                            <button
                                type="button"
                                onClick={handleStartWithTemplate}
                                className="flex-1 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors shadow-sm"
                            >
                                Start with Welcome Template
                            </button>
                            <button
                                type="button"
                                onClick={handleStartWithBlankCanvas}
                                className="flex-1 px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 transition-colors"
                            >
                                Start with Blank Canvas
                            </button>
                        </div>
                    </div>
                </div>
            );
        }

        return (
            <div className="flex-1 flex flex-col items-center justify-center bg-zinc-950 text-zinc-300 font-sans p-6 select-none">
                <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-xl p-6 shadow-2xl text-center space-y-4">
                    <div className="w-12 h-12 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto text-xl">
                        ⚠️
                    </div>
                    <div>
                        <h2 className="text-base font-semibold text-zinc-100">Invalid .rux JSON Syntax</h2>
                        <p className="text-xs text-zinc-400 mt-1">
                            The document contains invalid JSON syntax and could not be parsed.
                        </p>
                        {parseError && (
                            <p className="mt-2 px-3 py-2 rounded bg-zinc-950 border border-rose-900/50 text-rose-300 font-mono text-[11px] text-left break-words">
                                {parseError}
                            </p>
                        )}
                    </div>
                    <div className="flex items-center justify-center gap-3 pt-2">
                        <button
                            type="button"
                            onClick={handleOpenCodeTab}
                            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors shadow-sm"
                        >
                            Open in Code Tab to Fix
                        </button>
                        <button
                            type="button"
                            onClick={handleResetToDefault}
                            className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 transition-colors"
                        >
                            Reset to Default Template
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="flex-1 flex w-full h-full bg-zinc-950 overflow-hidden relative select-none"
        >
            {!isLeftCollapsed && (
                <aside
                    ref={leftSidebarRef}
                    style={{ width: `${leftWidth}px` }}
                    className="h-full flex flex-col bg-zinc-900 border-r border-zinc-800 shrink-0 overflow-hidden relative"
                >
                    <div
                        style={{ height: `${leftSplitRatio * 100}%` }}
                        className="flex flex-col overflow-hidden"
                    >
                        <ComponentPalette onDocumentChange={onDocumentChange} />
                    </div>

                    <div
                        onPointerDown={handleSplitResizeStart}
                        className="h-1 bg-zinc-800 hover:bg-blue-600 cursor-row-resize shrink-0 transition-colors"
                    />

                    <div
                        style={{ height: `${(1 - leftSplitRatio) * 100}%` }}
                        className="flex flex-col overflow-hidden"
                    >
                        <HierarchyTree onDocumentChange={onDocumentChange} />
                    </div>
                </aside>
            )}

            <div
                onPointerDown={handleLeftResizeStart}
                className="w-1 bg-zinc-800 hover:bg-blue-600 cursor-col-resize shrink-0 transition-colors z-10 relative flex items-center justify-center"
            >
                <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setIsLeftCollapsed(!isLeftCollapsed)}
                    className="absolute -left-2 w-4 h-6 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 border border-zinc-700 rounded-sm flex items-center justify-center z-20 text-[9px]"
                    title={isLeftCollapsed ? "Show Left Panel" : "Hide Left Panel"}
                >
                    {isLeftCollapsed ? "›" : "‹"}
                </button>
            </div>

            <main className="flex-1 flex flex-col h-full overflow-hidden relative min-w-0">
                <div
                    style={{ zIndex: Z_INDEX_TOOLBAR }}
                    className="h-8 px-3 bg-zinc-900/95 border-b border-zinc-800 flex items-center justify-between shrink-0 text-xs relative"
                >
                    <div className="inline-flex items-center bg-zinc-950 p-0.5 rounded-md border border-zinc-800">
                        <button
                            type="button"
                            onClick={() => setWorkspaceTab("canvas")}
                            title="Switch to visual drag-and-drop canvas editor"
                            className={`px-3 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                workspaceTab === "canvas"
                                    ? "bg-blue-600 text-white shadow-sm"
                                    : "text-zinc-400 hover:text-zinc-200"
                            }`}
                        >
                            Canvas
                        </button>
                        <button
                            type="button"
                            onClick={() => setWorkspaceTab("storyboard")}
                            title="Switch to multi-screen Storyboard route graph"
                            className={`px-3 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                workspaceTab === "storyboard"
                                    ? "bg-blue-600 text-white shadow-sm"
                                    : "text-zinc-400 hover:text-zinc-200"
                            }`}
                        >
                            Storyboard
                        </button>
                        <button
                            type="button"
                            onClick={() => setWorkspaceTab("interactions")}
                            title="Switch to visual event wiring graph for Rust handlers"
                            className={`px-3 py-0.5 rounded text-[11px] font-medium transition-colors ${
                                workspaceTab === "interactions"
                                    ? "bg-blue-600 text-white shadow-sm"
                                    : "text-zinc-400 hover:text-zinc-200"
                            }`}
                        >
                            Interactions
                        </button>
                    </div>
                    <div className="flex items-center gap-1 overflow-x-auto max-w-md">
                        {workspaceTab === "canvas" &&
                            screens.length > 1 &&
                            screens.map((screen) => (
                                <button
                                    key={screen.id}
                                    type="button"
                                    onClick={() =>
                                        executeDocumentMutation(
                                            `Switch screen to ${screen.name}`,
                                            (doc) => setActiveScreen(doc, screen.id)
                                        )
                                    }
                                    className={`px-2 py-0.5 rounded text-[10px] font-mono border shrink-0 transition-colors ${
                                        screen.id === activeScreenId
                                            ? "bg-indigo-600/30 border-indigo-400 text-indigo-200"
                                            : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                                    }`}
                                >
                                    {screen.name}
                                </button>
                            ))}
                        <button
                            type="button"
                            data-testid="toolbar-preview-flow-btn"
                            onClick={handleTogglePreviewFlow}
                            className={`px-2.5 py-0.5 rounded text-[11px] font-medium border shrink-0 transition-colors ${
                                isPrototypePreview
                                    ? "bg-emerald-600 border-emerald-400 text-white"
                                    : "bg-zinc-950 hover:bg-zinc-800 border-zinc-600 text-zinc-100"
                            }`}
                            title="Click through wired screen transitions interactively"
                        >
                            {isPrototypePreview ? "■ Stop Flow" : "▶ Preview Flow"}
                        </button>
                        {isPrototypePreview && prototypeBackStack.length > 0 && (
                            <button
                                type="button"
                                onClick={() => {
                                    const prev = popPrototypeScreen();
                                    if (prev) {
                                        executeDocumentMutation(`Back to ${prev}`, (doc) =>
                                            setActiveScreen(doc, prev)
                                        );
                                    }
                                }}
                                className="px-2 py-0.5 rounded text-[10px] font-mono bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-200 shrink-0"
                            >
                                ← Back
                            </button>
                        )}
                        {isPrototypePreview && activeScreen && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 font-mono text-[10px] shrink-0">
                                {activeScreen.route}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setIsQuickInsertOpen(true)}
                            className="px-2 py-0.5 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[11px] font-mono flex items-center gap-1"
                            title="Quick insert widget or prefab (/ or Ctrl+K)"
                        >
                            <span className="text-blue-400">/</span>
                            <span>Insert</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsAnnotationMode(!isAnnotationMode)}
                            className={`px-2 py-0.5 rounded border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                                isAnnotationMode
                                    ? "bg-amber-500/25 border-amber-400 text-amber-200"
                                    : "bg-zinc-950 hover:bg-zinc-800 border-zinc-700 text-zinc-300"
                            }`}
                            title="Toggle Feedback Pin annotation mode"
                        >
                            <span>📌</span>
                            <span>Pins{activePinCount > 0 ? ` (${activePinCount})` : ""}</span>
                        </button>
                        {activePinCount > 0 && (
                            <button
                                type="button"
                                onClick={() =>
                                    sendCopyAgentFeedbackPrompt(
                                        serializeRuxDocument(document),
                                        targetFramework
                                    )
                                }
                                className="px-2 py-0.5 rounded bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/40 text-amber-300 text-[11px] font-medium"
                                title="Copy AI agent prompt bundled with all active feedback pins"
                            >
                                Copy Agent Prompt ({activePinCount})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setIsAgentExportOpen(true)}
                            className="px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium flex items-center gap-1"
                            title="Export agent-readable wireframe JSON and design system tokens"
                        >
                            <span>🤖</span>
                            <span>Agent Export</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsAiPromptOpen(true)}
                            className="px-2.5 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 text-[11px] font-medium flex items-center gap-1"
                            title="Generate UI with AI Prompt-to-Canvas"
                        >
                            <span>✨</span>
                            <span>AI UI</span>
                        </button>
                        <span className="text-[10px] font-mono text-zinc-500">
                            {workspaceTab === "canvas"
                                ? "Visual Layout & Live Preview"
                                : workspaceTab === "storyboard"
                                ? "Multi-Screen Storyboard & Routes"
                                : "Visual Event Wiring -> Rust Mutators"}
                        </span>
                    </div>
                </div>
                {isPrototypePreview && workspaceTab === "canvas" && previewFlowState && (
                    <div
                        data-testid="preview-flow-banner"
                        className={`px-3 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] shrink-0 ${
                            previewFlowState.hint
                                ? "bg-amber-950/90 border-amber-700/70 text-amber-200"
                                : "bg-emerald-950/90 border-emerald-700/70 text-emerald-200"
                        }`}
                    >
                        <span className="truncate">
                            {previewFlowState.hint
                                ? previewFlowState.hint
                                : `Live Preview Flow · ${activeScreen?.name ?? "Screen"} (${activeScreen?.route ?? "/"}) · ${previewFlowState.transitionCount} transition(s)`}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                            {previewFlowState.hint && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsPrototypePreview(false);
                                        setWorkspaceTab("storyboard");
                                    }}
                                    className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-[10px]"
                                >
                                    Open Storyboard
                                </button>
                            )}
                            {!previewFlowState.hint && prototypeBackStack.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const prev = popPrototypeScreen();
                                        if (prev) {
                                            executeDocumentMutation(`Back to ${prev}`, (doc) =>
                                                setActiveScreen(doc, prev)
                                            );
                                        }
                                    }}
                                    className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-emerald-600/60 text-emerald-200 font-mono text-[10px]"
                                >
                                    ← Back
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setIsPrototypePreview(false)}
                                className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-600 text-zinc-100 text-[10px] font-medium"
                            >
                                ■ Stop Flow
                            </button>
                        </div>
                    </div>
                )}
                <div className="flex-1 relative overflow-hidden flex flex-col">
                    {workspaceTab === "interactions" ? (
                        <InteractionNodeEditor onDocumentChange={onDocumentChange} />
                    ) : workspaceTab === "storyboard" ? (
                        <StoryboardView onDocumentChange={onDocumentChange} />
                    ) : (
                        <ViewportContainer
                            document={document}
                            onDocumentChange={onDocumentChange}
                        />
                    )}
                </div>
                <AnimationTimeline onDocumentChange={onDocumentChange} />
            </main>

            <div
                onPointerDown={handleRightResizeStart}
                className="w-1 bg-zinc-800 hover:bg-blue-600 cursor-col-resize shrink-0 transition-colors z-10 relative flex items-center justify-center"
            >
                <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setIsRightCollapsed(!isRightCollapsed)}
                    className="absolute -right-2 w-4 h-6 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 border border-zinc-700 rounded-sm flex items-center justify-center z-20 text-[9px]"
                    title={isRightCollapsed ? "Show Inspector" : "Hide Inspector"}
                >
                    {isRightCollapsed ? "‹" : "›"}
                </button>
            </div>

            {!isRightCollapsed && (
                <aside
                    style={{ width: `${rightWidth}px` }}
                    className="h-full flex flex-col bg-zinc-900 border-l border-zinc-800 shrink-0 overflow-hidden"
                >
                    <InspectorPanel onDocumentChange={onDocumentChange} />
                </aside>
            )}
        </div>
    );
};
