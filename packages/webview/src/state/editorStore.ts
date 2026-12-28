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
    type DocumentLoadStatus,
    type FigmaTokenImportCounts,
    type GeneratedFile,
    type HotReloadStatePayload,
    type ProposedFileDiff,
    type RuxDocument,
    type SyncMode,
    type SyncServerStatusPayload,
    type TargetFramework,
    type TargetLanguage,
    type ViewMode,
    type WidgetNode,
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
    readonly documentStatus: DocumentLoadStatus;
    readonly parseError: string | null;
    readonly ipcConnectionTimedOut: boolean;
    readonly collaborationEnabled: boolean;
    readonly defaultFramework: TargetFramework;
    readonly syncMode: SyncMode;
    readonly pendingDiffPreview: {
        readonly previewId: string;
        readonly files: readonly ProposedFileDiff[];
        readonly outputDir: string;
        readonly targetFramework?: TargetFramework;
    } | null;
    readonly figmaImportError: string | null;
    readonly assetImportError: string | null;
    readonly customHandlers: readonly string[];
    readonly uiNotice: { readonly type: "info" | "success" | "error"; readonly message: string } | null;
    readonly clipboardNode: WidgetNode | null;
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
    readonly workspaceTab: "canvas" | "storyboard" | "interactions";
    readonly isPrototypePreview: boolean;
    readonly prototypeBackStack: readonly string[];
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
    readonly isAgentExportOpen: boolean;
    readonly isQuickInsertOpen: boolean;
    readonly isAnnotationMode: boolean;
    readonly activeAnnotationWidgetId: string | null;
    readonly lastAgentWireframeExport: {
        readonly success: boolean;
        readonly destination: "clipboard" | "file";
        readonly filePath?: string;
        readonly snapshotPath?: string;
        readonly error?: string;
    } | null;
    readonly lastFigmaTokensImportResult: {
        readonly success: boolean;
        readonly importedCounts?: FigmaTokenImportCounts;
        readonly warnings?: readonly string[];
        readonly themeFilePath?: string;
        readonly error?: string;
    } | null;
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
        isReadOnly: boolean,
        options?: {
            readonly documentStatus?: DocumentLoadStatus;
            readonly parseError?: string;
            readonly collaborationEnabled?: boolean;
            readonly defaultFramework?: TargetFramework;
            readonly syncMode?: SyncMode;
        }
    ) => void;
    readonly updateDocumentFromExternal: (
        rawText: string,
        document: RuxDocument | null,
        options?: {
            readonly documentStatus?: DocumentLoadStatus;
            readonly parseError?: string;
        }
    ) => void;
    readonly initializeNewDocument: (doc: RuxDocument) => string;
    readonly setConfigFlags: (config: {
        readonly collaborationEnabled: boolean;
        readonly defaultFramework?: TargetFramework;
        readonly syncMode?: SyncMode;
    }) => void;
    readonly setPendingDiffPreview: (
        preview: EditorState["pendingDiffPreview"]
    ) => void;
    readonly setFigmaImportError: (error: string | null) => void;
    readonly setAssetImportError: (error: string | null) => void;
    readonly addCustomHandler: (name: string) => void;
    readonly setUiNotice: (
        notice: { readonly type: "info" | "success" | "error"; readonly message: string } | null
    ) => void;
    readonly setClipboardNode: (node: WidgetNode | null) => void;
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
    readonly setWorkspaceTab: (tab: "canvas" | "storyboard" | "interactions") => void;
    readonly setIsPrototypePreview: (active: boolean) => void;
    readonly pushPrototypeScreen: (previousScreenId: string) => void;
    readonly popPrototypeScreen: () => string | null;
    readonly resetPrototypeBackStack: () => void;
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
    readonly setIsAgentExportOpen: (isOpen: boolean) => void;
    readonly setIsQuickInsertOpen: (isOpen: boolean) => void;
    readonly setIsAnnotationMode: (active: boolean) => void;
    readonly setActiveAnnotationWidgetId: (widgetId: string | null) => void;
    readonly setLastAgentWireframeExport: (
        result: EditorState["lastAgentWireframeExport"]
    ) => void;
    readonly setLastFigmaTokensImportResult: (
        result: EditorState["lastFigmaTokensImportResult"]
    ) => void;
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
    readonly syncServerStatus: SyncServerStatusPayload;
    readonly setFrameworkSyncStatus: (status: DaemonFrameworkSyncStatusResult) => void;
    readonly resolvedAssets: Readonly<Record<string, { readonly webviewUri: string; readonly exists: boolean }>>;
    readonly setResolvedAssets: (
        assets: Record<string, { readonly webviewUri: string; readonly exists: boolean }>
    ) => void;
    readonly setIsFrameworkSyncModalOpen: (isOpen: boolean) => void;
    readonly setIsValidationDrawerOpen: (isOpen: boolean) => void;
    readonly setBindingCompletions: (items: readonly BindingCompletionItem[]) => void;
    readonly setHotReloadState: (state: HotReloadStatePayload) => void;
    readonly setSyncServerStatus: (status: SyncServerStatusPayload) => void;
    readonly setIpcConnectionTimedOut: (timedOut: boolean) => void;
    readonly markClean: () => void;
}

const initialValidationResult: DaemonValidationResult = {
    valid: true,
    errors: [],
};

export const useEditorStore = create<EditorState>((set, get) => ({
    document: null,
    rawText: "",
    documentStatus: "loading",
    parseError: null,
    ipcConnectionTimedOut: false,
    collaborationEnabled: false,
    defaultFramework: "iced",
    syncMode: "auto-apply",
    pendingDiffPreview: null,
    figmaImportError: null,
    assetImportError: null,
    customHandlers: [],
    uiNotice: null,
    clipboardNode: null,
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
    frameworkVersion: "0.14",
    codegenDiagnostics: [],
    isGeneratingCode: false,
    lastExportResult: null,
    lastThemeExportResult: null,
    workspaceTab: "canvas",
    isPrototypePreview: false,
    prototypeBackStack: [],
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
    isAgentExportOpen: false,
    isQuickInsertOpen: false,
    isAnnotationMode: false,
    activeAnnotationWidgetId: null,
    lastAgentWireframeExport: null,
    lastFigmaTokensImportResult: null,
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
    syncServerStatus: {
        state: "stopped",
        url: "ws://127.0.0.1:4040/ws",
    },

    setInitialDocument: (rawText, doc, isDirty, isReadOnly, options) => {
        const parsed = doc ?? safeParseJson(rawText).document;
        const inferredStatus: DocumentLoadStatus =
            options?.documentStatus ??
            (parsed
                ? "loaded"
                : rawText.trim().length === 0
                ? "empty"
                : "syntax_error");
        const docFramework = parsed?.metadata?.target_frameworks?.[0];
        const nextFramework = docFramework ?? options?.defaultFramework ?? get().targetFramework;
        const nextLang: TargetLanguage =
            nextFramework === "fyne"
                ? "go"
                : nextFramework === "flet"
                ? "python"
                : "rust";

        const currentSelected = get().selectedNodeId;
        const nextSelected =
            parsed && currentSelected && findNodePath(parsed.root, currentSelected)
                ? currentSelected
                : parsed
                ? parsed.root.id
                : null;
        const breadcrumbs =
            parsed && nextSelected
                ? findNodePath(parsed.root, nextSelected) ?? []
                : [];

        if (parsed) {
            sharedCrdtBridge.syncFromLocalDocument(parsed, CRDT_ORIGIN_INIT);
            useHistoryStore.getState().clear();
        }

        set({
            document: parsed,
            rawText,
            documentStatus: inferredStatus,
            parseError: options?.parseError ?? null,
            ipcConnectionTimedOut: false,
            collaborationEnabled: options?.collaborationEnabled ?? get().collaborationEnabled,
            defaultFramework: options?.defaultFramework ?? get().defaultFramework,
            syncMode: options?.syncMode ?? get().syncMode,
            targetFramework: nextFramework,
            targetLanguage: nextLang,
            isDirty,
            isReadOnly,
            selectedNodeId: nextSelected,
            breadcrumbs,
        });
    },

    updateDocumentFromExternal: (rawText, doc, options) => {
        const parsed = doc ?? safeParseJson(rawText).document;
        const inferredStatus: DocumentLoadStatus =
            options?.documentStatus ??
            (parsed
                ? "loaded"
                : rawText.trim().length === 0
                ? "empty"
                : "syntax_error");
        const currentSelected = get().selectedNodeId;
        const nextSelected =
            parsed && currentSelected && findNodePath(parsed.root, currentSelected)
                ? currentSelected
                : parsed
                ? parsed.root.id
                : null;
        const breadcrumbs =
            parsed && nextSelected
                ? findNodePath(parsed.root, nextSelected) ?? []
                : [];

        if (parsed) {
            sharedCrdtBridge.syncFromLocalDocument(parsed, CRDT_ORIGIN_INIT);
            useHistoryStore.getState().clear();
        }

        set({
            document: parsed,
            rawText,
            documentStatus: inferredStatus,
            parseError: options?.parseError ?? null,
            ipcConnectionTimedOut: false,
            isDirty: false,
            selectedNodeId: nextSelected,
            breadcrumbs,
        });
    },

    initializeNewDocument: (doc) => {
        const serialized = serializeRuxDocument(doc);
        const primaryFramework = doc.metadata?.target_frameworks?.[0] ?? get().targetFramework;
        const nextLang: TargetLanguage =
            primaryFramework === "fyne"
                ? "go"
                : primaryFramework === "flet"
                ? "python"
                : "rust";

        sharedCrdtBridge.syncFromLocalDocument(doc, CRDT_ORIGIN_INIT);
        useHistoryStore.getState().clear();

        set({
            document: doc,
            rawText: serialized,
            documentStatus: "loaded",
            parseError: null,
            ipcConnectionTimedOut: false,
            targetFramework: primaryFramework,
            targetLanguage: nextLang,
            selectedNodeId: doc.root.id,
            breadcrumbs: [
                {
                    id: doc.root.id,
                    widgetType: doc.root.widget_type,
                    name: extractNodeText(doc.root),
                },
            ],
            isDirty: true,
        });
        return serialized;
    },

    setConfigFlags: (config) => {
        set({
            collaborationEnabled: config.collaborationEnabled,
            ...(config.defaultFramework ? { defaultFramework: config.defaultFramework } : {}),
            ...(config.syncMode ? { syncMode: config.syncMode } : {}),
        });
    },
    setPendingDiffPreview: (pendingDiffPreview) => set({ pendingDiffPreview }),

    setFigmaImportError: (figmaImportError) => set({ figmaImportError }),
    setAssetImportError: (assetImportError) => set({ assetImportError }),
    addCustomHandler: (name) =>
        set((state) => ({
            customHandlers: state.customHandlers.includes(name)
                ? state.customHandlers
                : [...state.customHandlers, name],
        })),
    setUiNotice: (uiNotice) => set({ uiNotice }),
    setClipboardNode: (clipboardNode) => set({ clipboardNode }),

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
        const parsedResult = safeParseJson(rawText);
        const parsedDoc = parsedResult.document;
        const selectedId = get().selectedNodeId;
        const breadcrumbs =
            parsedDoc && selectedId
                ? findNodePath(parsedDoc.root, selectedId) ?? get().breadcrumbs
                : get().breadcrumbs;

        if (parsedDoc) {
            sharedCrdtBridge.syncFromLocalDocument(parsedDoc);
        }

        const nextStatus: DocumentLoadStatus =
            parsedDoc
                ? "loaded"
                : rawText.trim().length === 0
                ? "empty"
                : "syntax_error";

        set({
            rawText,
            document: parsedDoc ?? (nextStatus === "empty" ? null : get().document),
            documentStatus: parsedDoc ? "loaded" : nextStatus,
            parseError: parsedResult.error ?? null,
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
    setIsPrototypePreview: (isPrototypePreview) => {
        set({
            isPrototypePreview,
            ...(isPrototypePreview ? {} : { prototypeBackStack: [] }),
        });
    },
    pushPrototypeScreen: (previousScreenId) => {
        set((state) => ({
            prototypeBackStack: [...state.prototypeBackStack, previousScreenId],
        }));
    },
    popPrototypeScreen: () => {
        const stack = get().prototypeBackStack;
        if (stack.length === 0) return null;
        const nextScreenId = stack[stack.length - 1];
        set({ prototypeBackStack: stack.slice(0, -1) });
        return nextScreenId;
    },
    resetPrototypeBackStack: () => {
        set({ prototypeBackStack: [] });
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
    setIsAgentExportOpen: (isAgentExportOpen) => {
        set({ isAgentExportOpen });
    },
    setIsQuickInsertOpen: (isQuickInsertOpen) => {
        set({ isQuickInsertOpen });
    },
    setIsAnnotationMode: (isAnnotationMode) => {
        set({ isAnnotationMode });
    },
    setActiveAnnotationWidgetId: (activeAnnotationWidgetId) => {
        set({ activeAnnotationWidgetId });
    },
    setLastAgentWireframeExport: (lastAgentWireframeExport) => {
        set({ lastAgentWireframeExport });
    },
    setLastFigmaTokensImportResult: (lastFigmaTokensImportResult) => {
        set({ lastFigmaTokensImportResult });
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
    isAgentExportOpen: false,
    isQuickInsertOpen: false,
    isAnnotationMode: false,
    activeAnnotationWidgetId: null,
    lastAgentWireframeExport: null,
    lastFigmaTokensImportResult: null,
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
    setSyncServerStatus: (syncServerStatus) => set({ syncServerStatus }),
    setIpcConnectionTimedOut: (ipcConnectionTimedOut) => set({ ipcConnectionTimedOut }),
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

sharedCrdtBridge.setOnRemoteUpdate((remoteDoc, originType = "remote") => {
    const rawText = serializeRuxDocument(remoteDoc);
    const currentState = useEditorStore.getState();
    const selectedId = currentState.selectedNodeId;
    const validSelectedId =
        selectedId && findNodePath(remoteDoc.root, selectedId)
            ? selectedId
            : remoteDoc.root.id;
    const breadcrumbs =
        findNodePath(remoteDoc.root, validSelectedId) ?? [
            {
                id: remoteDoc.root.id,
                widgetType: remoteDoc.root.widget_type,
                name: extractNodeText(remoteDoc.root),
            },
        ];
    useEditorStore.setState({
        document: remoteDoc,
        rawText,
        documentStatus: "loaded",
        parseError: null,
        selectedNodeId: validSelectedId,
        breadcrumbs,
        isDirty: originType === "undo" ? true : currentState.isDirty,
    });
    const summary = originType === "undo" ? "History Rollback" : "Remote CRDT Update";
    if (remoteDocumentSyncHandler) {
        remoteDocumentSyncHandler(rawText, summary);
    } else if (typeof window !== "undefined") {
        vscodeApi.postMessage({
            type: "DOCUMENT_CHANGE",
            rawText,
            summary,
        });
    }
});
