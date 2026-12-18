import { create } from "zustand";
import {
    type BindingCompletionItem,
    type BreadcrumbItem,
    type CodegenDiagnostic,
    type DaemonCodegenResult,
    type DaemonExportCodeResult,
    type DaemonFrameworkSyncStatusResult,
    type DaemonStatus,
    type DaemonValidationResult,
    type GeneratedFile,
    type HotReloadStatePayload,
    type RuxDocument,
    type TargetFramework,
    type TargetLanguage,
    type ViewMode,
    type WidgetNode,
    createDefaultStarterDocument,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { findNodePath, safeParseJson } from "../utils/treeTraversal.ts";
import { CRDT_ORIGIN_INIT } from "../crdt/crdtBridge.ts";
import { sharedCrdtBridge, sharedCrdtClient } from "./crdtStore.ts";
import { useHistoryStore } from "./historyStore.ts";
import { vscodeApi } from "../vscode.ts";

function extractNodeText(node: { id: string; properties?: { text?: unknown } }): string {
    const t = node.properties?.text;
    if (typeof t === "string") return t;
    if (typeof t === "object" && t && "value" in t) return String((t as { value: unknown }).value);
    return node.id;
}

export interface EditorState {
    readonly document: RuxDocument | null;
    readonly rawText: string;
    readonly viewMode: ViewMode;
    readonly selectedNodeId: string | null;
    readonly breadcrumbs: readonly BreadcrumbItem[];
    readonly validationResult: DaemonValidationResult;
    readonly daemonStatus: DaemonStatus;
    readonly isDirty: boolean;
    readonly isReadOnly: boolean;
    readonly generatedUiCode: string;
    readonly generatedControllerCode: string;
    readonly uiGeneratedFilename: string;
    readonly controllerFilename: string;
    readonly auxiliaryFiles: readonly GeneratedFile[];
    readonly frameworkVersion: string;
    readonly codegenDiagnostics: readonly CodegenDiagnostic[];
    readonly isGeneratingCode: boolean;
    readonly lastExportResult: DaemonExportCodeResult | null;
    readonly lastThemeExportResult: {
        readonly success: boolean;
        readonly filePath?: string;
        readonly filename?: string;
        readonly content?: string;
        readonly error?: string;
    } | null;
    readonly workspaceTab: "canvas" | "interactions";
    readonly animationPreviewActive: boolean;
    readonly animationIsPlaying: boolean;
    readonly animationCurrentTimeMs: number;
    readonly isAiPromptOpen: boolean;
    readonly aiGenerationState: {
        readonly isLoading: boolean;
        readonly requestId: string | null;
        readonly error: string | null;
        readonly lastResult: {
            readonly requestId: string;
            readonly success: boolean;
            readonly mode: "replace" | "insert";
            readonly targetParentId?: string;
            readonly document?: RuxDocument;
            readonly widgetNode?: WidgetNode;
        } | null;
    };
    readonly isSharePreviewOpen: boolean;
    readonly wasmBuildMeta: {
        readonly wasmSizeBytes?: number;
        readonly buildTimeMs?: number;
        readonly log?: string;
        readonly targetFramework?: TargetFramework;
        readonly cspRefreshed?: boolean;
    } | null;
    readonly wasmBundleExportResult: {
        readonly success: boolean;
        readonly outputDir?: string;
        readonly files?: readonly string[];
        readonly error?: string;
    } | null;
    readonly targetLanguage: TargetLanguage;
    readonly targetFramework: TargetFramework;
    readonly isThemeEditorOpen: boolean;
    readonly isAnimationTimelineOpen: boolean;
    readonly isFigmaImportOpen: boolean;
    readonly figmaImportProgress: { readonly step: string; readonly progress: number } | null;
    readonly isImportingFigma: boolean;
    readonly wasmPreviewUrl: string | null;
    readonly isCompilingWasm: boolean;
    readonly wasmError: string | null;
    readonly isNativePreview: boolean;
    readonly importedAssets: readonly {
        readonly alias: string;
        readonly relativePath: string;
        readonly fullPath: string;
        readonly assetType: string;
    }[];

    readonly setInitialDocument: (
        rawText: string,
        document: RuxDocument | null,
        isDirty: boolean,
        isReadOnly: boolean
    ) => void;
    readonly updateDocumentFromExternal: (
        rawText: string,
        document: RuxDocument | null
    ) => void;
    readonly reconcileAstFromCode: (
        document: RuxDocument,
        rawText: string
    ) => void;
    readonly setRawText: (rawText: string) => void;
    readonly setViewMode: (viewMode: ViewMode) => void;
    readonly setSelectedNodeId: (selectedNodeId: string | null) => void;
    readonly setValidationResult: (validationResult: DaemonValidationResult) => void;
    readonly setDaemonStatus: (daemonStatus: DaemonStatus) => void;
    readonly setCodegenResult: (result: DaemonCodegenResult) => void;
    readonly setExportResult: (result: DaemonExportCodeResult) => void;
    readonly setLastThemeExportResult: (result: {
        readonly success: boolean;
        readonly filePath?: string;
        readonly filename?: string;
        readonly content?: string;
        readonly error?: string;
    } | null) => void;
    readonly setWorkspaceTab: (tab: "canvas" | "interactions") => void;
    readonly setAnimationPreviewActive: (active: boolean) => void;
    readonly setAnimationIsPlaying: (playing: boolean) => void;
    readonly setAnimationCurrentTimeMs: (timeMs: number) => void;
    readonly resetAnimationPlayback: () => void;
    readonly setIsAiPromptOpen: (isOpen: boolean) => void;
    readonly setAiGenerationState: (state: EditorState["aiGenerationState"]) => void;
    readonly setIsSharePreviewOpen: (isOpen: boolean) => void;
    readonly setWasmBuildMeta: (meta: EditorState["wasmBuildMeta"]) => void;
    readonly setWasmBundleExportResult: (result: EditorState["wasmBundleExportResult"]) => void;
    readonly setIsGeneratingCode: (isGeneratingCode: boolean) => void;
    readonly setTargetLanguage: (targetLanguage: TargetLanguage) => void;
    readonly setTargetFramework: (targetFramework: TargetFramework) => void;
    readonly setIsThemeEditorOpen: (isOpen: boolean) => void;
    readonly setIsAnimationTimelineOpen: (isOpen: boolean) => void;
    readonly setIsFigmaImportOpen: (isOpen: boolean) => void;
    readonly setFigmaImportProgress: (
        progress: { readonly step: string; readonly progress: number } | null
    ) => void;
    readonly setIsImportingFigma: (isImporting: boolean) => void;
    readonly applyImportedFigmaDocument: (document: RuxDocument) => void;
    readonly setWasmPreviewUrl: (url: string | null) => void;
    readonly setIsCompilingWasm: (isCompiling: boolean) => void;
    readonly setWasmError: (error: string | null) => void;
    readonly setIsNativePreview: (isNative: boolean) => void;
    readonly addImportedAsset: (asset: {
        readonly alias: string;
        readonly relativePath: string;
        readonly fullPath: string;
        readonly assetType: string;
    }) => void;
    readonly frameworkSyncStatus: DaemonFrameworkSyncStatusResult | null;
    readonly isFrameworkSyncModalOpen: boolean;
    readonly isValidationDrawerOpen: boolean;
    readonly bindingCompletions: readonly BindingCompletionItem[];
    readonly hotReloadState: HotReloadStatePayload;
    readonly setFrameworkSyncStatus: (status: DaemonFrameworkSyncStatusResult) => void;
    readonly resolvedAssets: Readonly<Record<string, { readonly webviewUri: string; readonly exists: boolean }>>;
    readonly setResolvedAssets: (
        assets: Record<string, { readonly webviewUri: string; readonly exists: boolean }>
    ) => void;
    readonly setIsFrameworkSyncModalOpen: (isOpen: boolean) => void;
    readonly setIsValidationDrawerOpen: (isOpen: boolean) => void;
    readonly setBindingCompletions: (items: readonly BindingCompletionItem[]) => void;
    readonly setHotReloadState: (state: HotReloadStatePayload) => void;
    readonly markClean: () => void;
}

const initialValidationResult: DaemonValidationResult = {
    valid: true,
    errors: [],
};

export const useEditorStore = create<EditorState>((set, get) => ({
    document: null,
    rawText: "",
    viewMode: "scene_builder",
    selectedNodeId: null,
    breadcrumbs: [],
    validationResult: initialValidationResult,
    daemonStatus: "disconnected",
    isDirty: false,
    isReadOnly: false,
    generatedUiCode: "",
    generatedControllerCode: "",
    uiGeneratedFilename: "ui_generated.rs",
    controllerFilename: "controller.rs",
    auxiliaryFiles: [],
    frameworkVersion: "0.13",
    codegenDiagnostics: [],
    isGeneratingCode: false,
    lastExportResult: null,
    lastThemeExportResult: null,
    workspaceTab: "canvas",
    animationPreviewActive: false,
    animationIsPlaying: false,
    animationCurrentTimeMs: 0,
    isAiPromptOpen: false,
    aiGenerationState: {
        isLoading: false,
        requestId: null,
        error: null,
        lastResult: null,
    },
    isSharePreviewOpen: false,
    wasmBuildMeta: null,
    wasmBundleExportResult: null,
    targetLanguage: "rust",
    targetFramework: "iced",
    isThemeEditorOpen: false,
    isAnimationTimelineOpen: false,
    isFigmaImportOpen: false,
    figmaImportProgress: null,
    isImportingFigma: false,
    wasmPreviewUrl: null,
    isCompilingWasm: false,
    wasmError: null,
    isNativePreview: false,
    importedAssets: [],
    resolvedAssets: {},
    frameworkSyncStatus: null,
    isFrameworkSyncModalOpen: false,
    isValidationDrawerOpen: false,
    bindingCompletions: [],
    hotReloadState: {
        enabled: false,
        status: "idle",
        timestamp: 0,
    },

    setInitialDocument: (rawText, doc, isDirty, isReadOnly) => {
        let parsed = doc ?? safeParseJson(rawText).document;
        let textToUse = rawText;
        if (!parsed && rawText.trim().length === 0) {
            parsed = createDefaultStarterDocument();
            textToUse = serializeRuxDocument(parsed);
        }
        const selectedId = get().selectedNodeId;
        const breadcrumbs =
            parsed && selectedId
                ? findNodePath(parsed.root, selectedId) ?? []
                : parsed
                ? [
                      {
                          id: parsed.root.id,
                          widgetType: parsed.root.widget_type,
                          name: extractNodeText(parsed.root),
                      },
                  ]
                : [];

        if (parsed) {
            sharedCrdtBridge.syncFromLocalDocument(parsed, CRDT_ORIGIN_INIT);
            useHistoryStore.getState().clear();
        }

        set({
            document: parsed,
            rawText: textToUse,
            isDirty,
            isReadOnly,
            selectedNodeId: selectedId ?? (parsed ? parsed.root.id : null),
            breadcrumbs,
        });
    },

    updateDocumentFromExternal: (rawText, doc) => {
        const parsed = doc ?? safeParseJson(rawText).document;
        const selectedId = get().selectedNodeId;
        const breadcrumbs =
            parsed && selectedId
                ? findNodePath(parsed.root, selectedId) ?? []
                : parsed
                ? [
                      {
                          id: parsed.root.id,
                          widgetType: parsed.root.widget_type,
                          name: extractNodeText(parsed.root),
                      },
                  ]
                : [];

        if (parsed) {
            sharedCrdtBridge.syncFromLocalDocument(parsed, CRDT_ORIGIN_INIT);
            useHistoryStore.getState().clear();
        }

        set({
            document: parsed,
            rawText,
            isDirty: false,
            breadcrumbs,
        });
    },

    reconcileAstFromCode: (doc, rawText) => {
        const currentSelectedId = get().selectedNodeId;
        const targetNodeStillExists =
            currentSelectedId && findNodePath(doc.root, currentSelectedId);

        const activeSelectedId = targetNodeStillExists
            ? currentSelectedId
            : doc.root.id;

        const breadcrumbs = findNodePath(doc.root, activeSelectedId) ?? [
            {
                id: doc.root.id,
                widgetType: doc.root.widget_type,
                name: extractNodeText(doc.root),
            },
        ];

        sharedCrdtBridge.syncFromLocalDocument(doc, CRDT_ORIGIN_INIT);
        useHistoryStore.getState().clear();

        set({
            document: doc,
            rawText,
            selectedNodeId: activeSelectedId,
            breadcrumbs,
            isDirty: false,
        });
    },

    setRawText: (rawText) => {
        const { document } = safeParseJson(rawText);
        const selectedId = get().selectedNodeId;
        const breadcrumbs =
            document && selectedId
                ? findNodePath(document.root, selectedId) ?? get().breadcrumbs
                : get().breadcrumbs;

        if (document) {
            sharedCrdtBridge.syncFromLocalDocument(document);
        }

        set({
            rawText,
            document: document ?? get().document,
            isDirty: true,
            breadcrumbs,
        });
    },

    setViewMode: (viewMode) => {
        if (viewMode === "scene_builder") {
            const currentRaw = get().rawText;
            const parsed = safeParseJson(currentRaw).document;
            if (parsed) {
                const selectedId = get().selectedNodeId;
                const breadcrumbs = selectedId
                    ? findNodePath(parsed.root, selectedId) ?? []
                    : [
                          {
                              id: parsed.root.id,
                              widgetType: parsed.root.widget_type,
                              name: extractNodeText(parsed.root),
                          },
                      ];
                set({
                    viewMode,
                    document: parsed,
                    breadcrumbs,
                });
                return;
            }
        }
        set({ viewMode });
    },

    setSelectedNodeId: (selectedNodeId) => {
        const currentDoc = get().document;
        const breadcrumbs =
            currentDoc && selectedNodeId
                ? findNodePath(currentDoc.root, selectedNodeId) ?? []
                : [];

        sharedCrdtClient.updateSelection(selectedNodeId);

        set({
            selectedNodeId,
            breadcrumbs,
        });
    },

    setValidationResult: (validationResult) => {
        set({ validationResult });
    },

    setDaemonStatus: (daemonStatus) => {
        set({ daemonStatus });
    },

    setCodegenResult: (result) => {
        const fw = result.target_framework ?? get().targetFramework;
        const defaultUi = fw === "fyne" ? "ui_generated.go" : fw === "flet" ? "ui_generated.py" : "ui_generated.rs";
        const defaultCtrl = fw === "fyne" ? "controller.go" : fw === "flet" ? "controller.py" : "controller.rs";

        set({
            generatedUiCode: result.ui_generated_code,
            generatedControllerCode: result.controller_code,
            uiGeneratedFilename: result.ui_generated_filename ?? defaultUi,
            controllerFilename: result.controller_filename ?? defaultCtrl,
            auxiliaryFiles: result.auxiliary_files ?? [],
            frameworkVersion: result.framework_version ?? "",
            codegenDiagnostics: result.diagnostics,
            isGeneratingCode: false,
        });
    },

    setExportResult: (result) => {
        set({
            lastExportResult: result,
            codegenDiagnostics: result.diagnostics,
        });
    },

    setLastThemeExportResult: (lastThemeExportResult) => {
        set({ lastThemeExportResult });
    },

    setWorkspaceTab: (workspaceTab) => {
        set({ workspaceTab });
    },

    setAnimationPreviewActive: (animationPreviewActive) => {
        set({ animationPreviewActive });
    },

    setAnimationIsPlaying: (animationIsPlaying) => {
        set({
            animationIsPlaying,
            ...(animationIsPlaying ? { animationPreviewActive: true } : {}),
        });
    },

    setAnimationCurrentTimeMs: (animationCurrentTimeMs) => {
        set({ animationCurrentTimeMs });
    },

    resetAnimationPlayback: () => {
        set({
            animationIsPlaying: false,
            animationCurrentTimeMs: 0,
    isAiPromptOpen: false,
    aiGenerationState: {
        isLoading: false,
        requestId: null,
        error: null,
        lastResult: null,
    },
    isSharePreviewOpen: false,
    wasmBuildMeta: null,
    wasmBundleExportResult: null,
            animationPreviewActive: false,
        });
    },

    setIsGeneratingCode: (isGeneratingCode) => {
        set({ isGeneratingCode });
    },

    setTargetLanguage: (targetLanguage) => {
        set({ targetLanguage });
    },

    setTargetFramework: (targetFramework) => {
        const lang: TargetLanguage =
            targetFramework === "fyne"
                ? "go"
                : targetFramework === "flet"
                ? "python"
                : "rust";

        const defaultUi = targetFramework === "fyne" ? "ui_generated.go" : targetFramework === "flet" ? "ui_generated.py" : "ui_generated.rs";
        const defaultCtrl = targetFramework === "fyne" ? "controller.go" : targetFramework === "flet" ? "controller.py" : "controller.rs";

        set({
            targetFramework,
            targetLanguage: lang,
            uiGeneratedFilename: defaultUi,
            controllerFilename: defaultCtrl,
        });
    },

    setIsThemeEditorOpen: (isThemeEditorOpen) => {
        set({ isThemeEditorOpen });
    },

    setIsAnimationTimelineOpen: (isAnimationTimelineOpen) => {
        set({ isAnimationTimelineOpen });
    },

    setIsFigmaImportOpen: (isFigmaImportOpen) => {
        set({ isFigmaImportOpen });
    },

    setFigmaImportProgress: (figmaImportProgress) => {
        set({ figmaImportProgress });
    },

    setIsImportingFigma: (isImportingFigma) => {
        set({ isImportingFigma });
    },

    applyImportedFigmaDocument: (doc) => {
        const rawText = serializeRuxDocument(doc);
        sharedCrdtBridge.syncFromLocalDocument(doc, CRDT_ORIGIN_INIT);
        useHistoryStore.getState().clear();
        set({
            document: doc,
            rawText,
            selectedNodeId: doc.root.id,
            breadcrumbs: [
                {
                    id: doc.root.id,
                    widgetType: doc.root.widget_type,
                    name: extractNodeText(doc.root),
                },
            ],
            isDirty: true,
            isFigmaImportOpen: false,
            isImportingFigma: false,
            figmaImportProgress: null,
        });
    },

    setWasmPreviewUrl: (url) => set({ wasmPreviewUrl: url }),
    setIsCompilingWasm: (isCompiling) => set({ isCompilingWasm: isCompiling }),
    setWasmError: (error) => set({ wasmError: error }),
    setIsNativePreview: (isNative) => set({ isNativePreview: isNative }),
    setIsAiPromptOpen: (isAiPromptOpen) => set({ isAiPromptOpen }),
    setAiGenerationState: (aiGenerationState) => set({ aiGenerationState }),
    setIsSharePreviewOpen: (isSharePreviewOpen) => set({ isSharePreviewOpen }),
    setWasmBuildMeta: (wasmBuildMeta) => set({ wasmBuildMeta }),
    setWasmBundleExportResult: (wasmBundleExportResult) => set({ wasmBundleExportResult }),
    addImportedAsset: (asset) =>
        set((state) => ({
            importedAssets: [...state.importedAssets, asset],
        })),
    setFrameworkSyncStatus: (status) => set({ frameworkSyncStatus: status }),
    setIsFrameworkSyncModalOpen: (isOpen) => set({ isFrameworkSyncModalOpen: isOpen }),
    setIsValidationDrawerOpen: (isOpen) => set({ isValidationDrawerOpen: isOpen }),
    setBindingCompletions: (bindingCompletions) => set({ bindingCompletions }),
    setHotReloadState: (hotReloadState) => set({ hotReloadState }),
    setResolvedAssets: (assets) =>
        set((state) => ({
            resolvedAssets: {
                ...state.resolvedAssets,
                ...assets,
            },
        })),

    markClean: () => {
        set({ isDirty: false });
    },
}));

let remoteDocumentSyncHandler: ((rawText: string, summary: string) => void) | null = null;

export function setRemoteDocumentSyncHandler(
    handler: ((rawText: string, summary: string) => void) | null
): void {
    remoteDocumentSyncHandler = handler;
}

sharedCrdtBridge.setOnRemoteUpdate((remoteDoc) => {
    const rawText = serializeRuxDocument(remoteDoc);
    const selectedId = useEditorStore.getState().selectedNodeId;
    const breadcrumbs =
        selectedId
            ? findNodePath(remoteDoc.root, selectedId) ?? []
            : [
                  {
                      id: remoteDoc.root.id,
                      widgetType: remoteDoc.root.widget_type,
                      name: extractNodeText(remoteDoc.root),
                  },
              ];
    useEditorStore.setState({
        document: remoteDoc,
        rawText,
        breadcrumbs,
    });
    if (remoteDocumentSyncHandler) {
        remoteDocumentSyncHandler(rawText, "Remote CRDT Update");
    } else if (typeof window !== "undefined") {
        vscodeApi.postMessage({
            type: "DOCUMENT_CHANGE",
            rawText,
            summary: "Remote CRDT Update",
        });
    }
});
