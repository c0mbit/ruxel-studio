import { useCallback, useEffect } from "react";
import * as Y from "yjs";
import {
    type ExtensionToWebviewMessage,
    type TargetFramework,
    type TargetLanguage,
    type ViewMode,
    type WebviewToExtensionMessage,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { CRDT_ORIGIN_REMOTE } from "../crdt/crdtBridge";
import { sharedCrdtBridge } from "../state/crdtStore";
import { useEditorStore } from "../state/editorStore";
import { useHistoryStore } from "../state/historyStore";
import { usePresetStore } from "../state/presetStore";
import { vscodeApi } from "../vscode";

function cleanPayloadText(rawText: string): string {
    try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === "object") {
            return serializeRuxDocument(parsed as Record<string, unknown>);
        }
    } catch {
        return rawText;
    }
    return rawText;
}

export const READY_RETRY_INTERVAL_MS = 350;
export const READY_MAX_RETRIES = 10;

export const KNOWN_EXTENSION_MESSAGE_TYPES: ReadonlySet<ExtensionToWebviewMessage["type"]> = new Set([
    "DOCUMENT_INIT",
    "DOCUMENT_UPDATE",
    "CONFIG_UPDATE",
    "VALIDATION_RESULT",
    "DAEMON_STATUS",
    "SELECT_NODE_EXTERNAL",
    "APPLY_PATCH_RESULT",
    "GENERATE_CODE_RESULT",
    "EXPORT_CODE_RESULT",
    "AST_UPDATED_FROM_CODE",
    "FIGMA_IMPORT_RESULT",
    "FIGMA_IMPORT_PROGRESS",
    "WASM_PREVIEW_RESULT",
    "IMPORT_ASSET_RESULT",
    "FRAMEWORK_SYNC_STATUS_RESULT",
    "SAVE_COMPLETE",
    "CRDT_DELTA_UPDATE",
    "CRDT_SYNC_RESPONSE",
    "ERROR",
    "ASSET_MAP_UPDATE",
    "FETCH_PRESETS_RESULT",
    "SAVE_PRESET_RESULT",
    "DELETE_PRESET_RESULT",
    "JUMP_TO_CODE_RESULT",
    "BINDING_COMPLETIONS_RESULT",
    "HOT_RELOAD_STATUS",
    "EXPORT_THEME_RESULT",
    "AI_UI_GENERATION_RESULT",
    "EXPORT_WASM_BUNDLE_RESULT",
    "SYNC_SERVER_STATUS",
    "DIFF_PREVIEW_PENDING",
    "DIFF_PREVIEW_RESOLVED",
    "EXPORT_AGENT_WIREFRAME_RESULT",
    "AGENT_FEEDBACK_PROMPT_RESULT",
    "FIGMA_TOKENS_IMPORT_RESULT",
    "SYNC_HISTORY_RESULT",
]);

export function isValidExtensionMessage(data: unknown): data is ExtensionToWebviewMessage {
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
        return false;
    }
    const candidateType = (data as { readonly type?: unknown }).type;
    if (typeof candidateType !== "string") {
        return false;
    }
    return KNOWN_EXTENSION_MESSAGE_TYPES.has(candidateType as ExtensionToWebviewMessage["type"]);
}

export function isAllowedExtensionMessageSource(
    source: MessageEventSource | null,
    doc: Pick<Document, "querySelectorAll"> | undefined = typeof document !== "undefined" ? document : undefined
): boolean {
    if (!source || !doc) {
        return true;
    }
    const frames = doc.querySelectorAll("iframe");
    for (let i = 0; i < frames.length; i++) {
        if (frames[i].contentWindow === source) {
            return false;
        }
    }
    return true;
}

let listenerRefCount = 0;
let activeMessageListener: ((event: MessageEvent<ExtensionToWebviewMessage>) => void) | null = null;
let readyRetryTimer: ReturnType<typeof setInterval> | null = null;
let hasReceivedInitialDocument = false;

export function stopReadyHandshake(): void {
    if (readyRetryTimer !== null) {
        clearInterval(readyRetryTimer);
        readyRetryTimer = null;
    }
}

export function resetReadyHandshakeState(): void {
    stopReadyHandshake();
    hasReceivedInitialDocument = false;
}

export function startReadyHandshake(options?: {
    readonly postMessage?: (msg: WebviewToExtensionMessage) => void;
    readonly intervalMs?: number;
    readonly maxRetries?: number;
    readonly onTimeout?: () => void;
    readonly isLoaded?: () => boolean;
}): () => void {
    stopReadyHandshake();
    const send = options?.postMessage ?? ((msg: WebviewToExtensionMessage) => vscodeApi.postMessage(msg));
    const intervalMs = options?.intervalMs ?? READY_RETRY_INTERVAL_MS;
    const maxRetries = options?.maxRetries ?? READY_MAX_RETRIES;
    const onTimeout = options?.onTimeout ?? (() => useEditorStore.getState().setIpcConnectionTimedOut(true));
    const isLoaded = options?.isLoaded ?? (() => useEditorStore.getState().documentStatus !== "loading");

    if (hasReceivedInitialDocument || isLoaded()) {
        hasReceivedInitialDocument = true;
        return stopReadyHandshake;
    }

    let retries = 0;
    send({ type: "READY" });

    readyRetryTimer = setInterval(() => {
        if (hasReceivedInitialDocument || isLoaded()) {
            hasReceivedInitialDocument = true;
            stopReadyHandshake();
            return;
        }
        if (retries < maxRetries) {
            retries += 1;
            send({ type: "READY" });
        } else {
            stopReadyHandshake();
            onTimeout();
        }
    }, intervalMs);

    return stopReadyHandshake;
}

export function dispatchIncomingExtensionMessage(
    event: MessageEvent<ExtensionToWebviewMessage>
): void {
    if (!isAllowedExtensionMessageSource(event.source)) {
        return;
    }
    if (!isValidExtensionMessage(event.data)) {
        return;
    }
    const message = event.data;

    switch (message.type) {
        case "DOCUMENT_INIT":
            hasReceivedInitialDocument = true;
            stopReadyHandshake();
            useHistoryStore.getState().clear();
            useEditorStore.getState().setInitialDocument(
                message.rawText,
                message.document,
                message.isDirty,
                message.isReadOnly,
                {
                    documentStatus: message.documentStatus,
                    parseError: message.parseError,
                    collaborationEnabled: message.collaborationEnabled,
                    defaultFramework: message.defaultFramework,
                    syncMode: message.syncMode,
                }
            );
            break;
        case "DOCUMENT_UPDATE": {
            const currentState = useEditorStore.getState();
            const currentRaw = currentState.rawText;
            if (
                currentRaw &&
                message.rawText &&
                currentRaw.replace(/\r\n/g, "\n") === message.rawText.replace(/\r\n/g, "\n") &&
                currentState.documentStatus === (message.documentStatus ?? currentState.documentStatus)
            ) {
                return;
            }
            useEditorStore.getState().updateDocumentFromExternal(
                message.rawText,
                message.document,
                {
                    documentStatus: message.documentStatus,
                    parseError: message.parseError,
                }
            );
            break;
        }
        case "CONFIG_UPDATE":
            useEditorStore.getState().setConfigFlags({
                collaborationEnabled: message.collaborationEnabled,
                defaultFramework: message.defaultFramework,
                syncMode: message.syncMode,
            });
            break;
        case "SAVE_COMPLETE":
            if (message.success) {
                useEditorStore.getState().markClean();
            } else {
                useEditorStore.getState().setUiNotice({
                    type: "error",
                    message: "Failed to save .rux document to disk.",
                });
            }
            break;
        case "VALIDATION_RESULT":
            useEditorStore.getState().setValidationResult(message.result);
            break;
        case "DAEMON_STATUS":
            useEditorStore.getState().setDaemonStatus(message.status);
            break;
        case "SELECT_NODE_EXTERNAL":
            useEditorStore.getState().setSelectedNodeId(message.nodeId);
            break;
        case "GENERATE_CODE_RESULT":
            useEditorStore.getState().setCodegenResult(message.result);
            break;
        case "EXPORT_CODE_RESULT":
            useEditorStore.getState().setExportResult(message.result);
            break;
        case "AST_UPDATED_FROM_CODE":
            useEditorStore.getState().reconcileAstFromCode(message.document, message.rawText);
            break;
        case "FIGMA_IMPORT_PROGRESS":
            useEditorStore.getState().setFigmaImportProgress({
                step: message.step,
                progress: message.progress,
            });
            break;
        case "FIGMA_IMPORT_RESULT":
            useEditorStore.getState().setIsImportingFigma(false);
            if (message.success && message.result) {
                useEditorStore.getState().setFigmaImportError(null);
                useEditorStore.getState().applyImportedFigmaDocument(message.result.document);
            } else {
                useEditorStore.getState().setFigmaImportProgress(null);
                useEditorStore.getState().setFigmaImportError(
                    message.error ?? "Figma import failed."
                );
            }
            break;
        case "WASM_PREVIEW_RESULT":
            useEditorStore.getState().setIsCompilingWasm(false);
            useEditorStore.getState().setWasmBuildMeta({
                wasmSizeBytes: message.wasmSizeBytes,
                buildTimeMs: message.buildTimeMs,
                log: message.log,
                targetFramework: message.targetFramework,
                cspRefreshed: message.cspRefreshed,
            });
            if (message.success && message.previewUrl) {
                useEditorStore.getState().setWasmPreviewUrl(message.previewUrl);
                useEditorStore.getState().setWasmError(null);
                if (message.autoOpenPreview) {
                    useEditorStore.getState().setIsNativePreview(true);
                }
            } else if (message.error) {
                useEditorStore.getState().setWasmError(message.error);
            }
            break;
        case "EXPORT_WASM_BUNDLE_RESULT":
            useEditorStore.getState().setWasmBundleExportResult({
                success: message.success,
                outputDir: message.outputDir,
                files: message.files,
                error: message.error,
            });
            break;
        case "IMPORT_ASSET_RESULT":
            if (message.success && message.result) {
                useEditorStore.getState().setAssetImportError(null);
                useEditorStore.getState().addImportedAsset({
                    alias: message.result.alias,
                    relativePath: message.result.relative_path,
                    fullPath: message.result.full_path,
                    assetType: message.result.asset_type,
                });
            } else {
                useEditorStore.getState().setAssetImportError(
                    message.error ?? "Failed to import asset."
                );
            }
            break;
        case "FRAMEWORK_SYNC_STATUS_RESULT":
            useEditorStore.getState().setFrameworkSyncStatus(message.result);
            break;
        case "ASSET_MAP_UPDATE":
            useEditorStore.getState().setResolvedAssets(message.assets);
            break;
        case "FETCH_PRESETS_RESULT":
            usePresetStore.getState().handleFetchPresetsResult(message);
            break;
        case "SAVE_PRESET_RESULT":
            usePresetStore.getState().handleSavePresetResult(message);
            break;
        case "DELETE_PRESET_RESULT":
            usePresetStore.getState().handleDeletePresetResult(message);
            break;
        case "JUMP_TO_CODE_RESULT":
            if (!message.found) {
                useEditorStore.getState().setUiNotice({
                    type: "info",
                    message: `Could not locate '${message.nodeId}' in .rux or exported Rust code.`,
                });
            }
            break;
        case "BINDING_COMPLETIONS_RESULT":
            useEditorStore.getState().setBindingCompletions(message.items);
            break;
        case "HOT_RELOAD_STATUS":
            useEditorStore.getState().setHotReloadState(message.payload);
            break;
        case "SYNC_SERVER_STATUS":
            useEditorStore.getState().setSyncServerStatus({
                state: message.state,
                url: message.url,
                pid: message.pid,
                error: message.error,
            });
            break;
        case "DIFF_PREVIEW_PENDING":
            useEditorStore.getState().setPendingDiffPreview({
                previewId: message.previewId,
                files: message.files,
                outputDir: message.outputDir,
                targetFramework: message.targetFramework,
            });
            break;
        case "DIFF_PREVIEW_RESOLVED":
            useEditorStore.getState().setPendingDiffPreview(null);
            if (message.message) {
                useEditorStore.getState().setUiNotice({
                    type: message.applied ? "success" : "info",
                    message: message.message,
                });
            }
            break;
        case "EXPORT_AGENT_WIREFRAME_RESULT":
            useEditorStore.getState().setLastAgentWireframeExport({
                success: message.success,
                destination: message.destination,
                filePath: message.filePath,
                snapshotPath: message.snapshotPath,
                error: message.error,
            });
            useEditorStore.getState().setUiNotice({
                type: message.success ? "success" : "error",
                message: message.success
                    ? message.destination === "clipboard"
                        ? "Copied AI agent wireframe context to clipboard."
                        : `Exported AI wireframe to ${message.filePath ?? "workspace"}.`
                    : message.error ?? "Failed to export AI wireframe.",
            });
            break;
        case "AGENT_FEEDBACK_PROMPT_RESULT":
            useEditorStore.getState().setUiNotice({
                type: message.success ? "success" : "error",
                message: message.success
                    ? `Copied agent prompt with ${message.pinCount} feedback pin(s).`
                    : message.error ?? "Failed to build feedback prompt.",
            });
            break;
        case "FIGMA_TOKENS_IMPORT_RESULT":
            useEditorStore.getState().setLastFigmaTokensImportResult({
                success: message.success,
                importedCounts: message.importedCounts,
                warnings: message.warnings,
                themeFilePath: message.themeFilePath,
                error: message.error,
            });
            if (message.success && message.theme) {
                const currentDoc = useEditorStore.getState().document;
                if (currentDoc) {
                    const updatedDoc = { ...currentDoc, theme: message.theme };
                    const serialized = serializeRuxDocument(updatedDoc);
                    useEditorStore.getState().setRawText(serialized);
                    vscodeApi.postMessage({
                        type: "DOCUMENT_CHANGE",
                        rawText: serialized,
                        summary: "Import Figma Design Tokens",
                    });
                }
                const c = message.importedCounts;
                const total = c
                    ? c.colors + c.typography + c.spacing + c.border_radii + c.shadows
                    : 0;
                useEditorStore.getState().setUiNotice({
                    type: "success",
                    message: message.themeFilePath
                        ? `Imported ${total} token(s) and updated ${message.themeFilePath}.`
                        : `Imported ${total} Figma design token(s) into theme.`,
                });
            } else {
                useEditorStore.getState().setUiNotice({
                    type: "error",
                    message: message.error ?? "Failed to import Figma design tokens.",
                });
            }
            break;
        case "SYNC_HISTORY_RESULT":
            if (message.applied && message.document && message.ruxContent) {
                useEditorStore
                    .getState()
                    .reconcileAstFromCode(message.document, message.ruxContent);
                useEditorStore.getState().setUiNotice({
                    type: "info",
                    message: `${message.direction === "undo" ? "Undid" : "Redid"} ${message.summary ?? "sync patch"} (${message.restoredFiles.length} file(s)).`,
                });
            } else if (!message.applied) {
                const historyStore = useHistoryStore.getState();
                if (message.direction === "undo") {
                    historyStore.undo();
                } else {
                    historyStore.redo();
                }
            } else if (message.error) {
                useEditorStore.getState().setUiNotice({
                    type: "error",
                    message: message.error,
                });
            }
            break;
        case "EXPORT_THEME_RESULT":
            useEditorStore.getState().setLastThemeExportResult({
                success: message.success,
                filePath: message.filePath,
                filename: message.filename,
                content: message.content,
                error: message.error,
            });
            break;
        case "AI_UI_GENERATION_RESULT": {
            const currentAiState = useEditorStore.getState().aiGenerationState;
            if (
                currentAiState.requestId &&
                message.requestId &&
                currentAiState.requestId !== message.requestId
            ) {
                return;
            }
            if (!currentAiState.isLoading && !currentAiState.requestId) {
                return;
            }
            useEditorStore.getState().setAiGenerationState({
                isLoading: false,
                requestId: message.requestId,
                error: message.success ? null : message.error ?? "AI generation failed",
                lastResult: message.success
                    ? {
                          requestId: message.requestId,
                          success: true,
                          mode: message.mode,
                          targetParentId: message.targetParentId,
                          document: message.document,
                          widgetNode: message.widgetNode,
                      }
                    : null,
            });
            break;
        }
        case "CRDT_DELTA_UPDATE": {
            try {
                const binaryStr = window.atob(message.deltaBase64);
                const bytes = new Uint8Array(binaryStr.length);
                for (let i = 0; i < binaryStr.length; i++) {
                    bytes[i] = binaryStr.charCodeAt(i);
                }
                Y.applyUpdate(sharedCrdtBridge.getYDoc(), bytes, CRDT_ORIGIN_REMOTE);
            } catch (err) {
                console.error("Failed to apply CRDT delta from extension:", err);
            }
            break;
        }
        case "CRDT_SYNC_RESPONSE": {
            if (message.deltaBase64) {
                try {
                    const binaryStr = window.atob(message.deltaBase64);
                    const bytes = new Uint8Array(binaryStr.length);
                    for (let i = 0; i < binaryStr.length; i++) {
                        bytes[i] = binaryStr.charCodeAt(i);
                    }
                    Y.applyUpdate(sharedCrdtBridge.getYDoc(), bytes, CRDT_ORIGIN_REMOTE);
                } catch (err) {
                    console.error("Failed to apply CRDT sync response in webview:", err);
                }
            }
            break;
        }
        case "ERROR": {
            const store = useEditorStore.getState();
            store.setIsGeneratingCode(false);
            store.setIsImportingFigma(false);
            store.setFigmaImportProgress(null);
            store.setIsCompilingWasm(false);
            if (store.aiGenerationState.isLoading) {
                store.setAiGenerationState({
                    ...store.aiGenerationState,
                    isLoading: false,
                    error: message.message,
                });
            }
            store.setUiNotice({
                type: "error",
                message: message.message || `Error (${message.code})`,
            });
            break;
        }
    }
}

export function useExtensionIpc() {
    useEffect(() => {
        if (listenerRefCount === 0) {
            activeMessageListener = dispatchIncomingExtensionMessage;
            window.addEventListener("message", activeMessageListener);
            if (useEditorStore.getState().documentStatus === "loading") {
                startReadyHandshake();
            }
        }
        listenerRefCount++;

        return () => {
            listenerRefCount--;
            if (listenerRefCount <= 0) {
                listenerRefCount = 0;
                stopReadyHandshake();
                if (activeMessageListener) {
                    window.removeEventListener("message", activeMessageListener);
                    activeMessageListener = null;
                }
            }
        };
    }, []);

    const postMessage = useCallback((message: WebviewToExtensionMessage) => {
        vscodeApi.postMessage(message);
    }, []);

    const sendDocumentChange = useCallback(
        (rawText: string, summary?: string) => {
            postMessage({
                type: "DOCUMENT_CHANGE",
                rawText: cleanPayloadText(rawText),
                summary,
            });
        },
        [postMessage]
    );

    const sendSelectNode = useCallback(
        (nodeId: string | null) => {
            postMessage({
                type: "SELECT_NODE",
                nodeId,
            });
        },
        [postMessage]
    );

    const sendValidateRequest = useCallback(
        (rawText: string) => {
            postMessage({
                type: "VALIDATE_REQUEST",
                rawText: cleanPayloadText(rawText),
            });
        },
        [postMessage]
    );

    const sendSwitchViewMode = useCallback(
        (mode: ViewMode) => {
            postMessage({
                type: "SWITCH_VIEW_MODE",
                mode,
            });
        },
        [postMessage]
    );

    const sendRequestSave = useCallback((rawText?: string) => {
        const textToSave = rawText ?? useEditorStore.getState().rawText;
        postMessage({
            type: "REQUEST_SAVE",
            rawText: cleanPayloadText(textToSave),
        });
    }, [postMessage]);

    const sendGenerateCode = useCallback(
        (
            rawText: string,
            existingController?: string,
            targetLanguage?: TargetLanguage,
            targetFramework?: TargetFramework
        ) => {
            useEditorStore.getState().setIsGeneratingCode(true);
            postMessage({
                type: "GENERATE_CODE_REQUEST",
                rawText: cleanPayloadText(rawText),
                existingController,
                targetLanguage,
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendExportCode = useCallback(
        (
            rawText: string,
            outputDir?: string,
            targetLanguage?: TargetLanguage,
            targetFramework?: TargetFramework
        ) => {
            postMessage({
                type: "EXPORT_CODE_TO_DISK",
                rawText: cleanPayloadText(rawText),
                outputDir,
                targetLanguage,
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendExecuteCommand = useCallback(
        (command: "undo" | "redo" | "save" | "format") => {
            postMessage({
                type: "EXECUTE_COMMAND",
                command,
            });
        },
        [postMessage]
    );

    const sendImportFigma = useCallback(
        (figmaToken?: string, fileKeyOrUrl?: string, nodeId?: string, figmaJson?: string) => {
            useEditorStore.getState().setIsImportingFigma(true);
            useEditorStore.getState().setFigmaImportProgress({
                step: figmaJson ? "Ingesting Figma Plugin JSON..." : "Connecting to Figma REST API...",
                progress: 10,
            });
            postMessage({
                type: "FIGMA_IMPORT_REQUEST",
                figmaToken,
                fileKeyOrUrl,
                nodeId,
                figmaJson,
            });
        },
        [postMessage]
    );

    const sendCompileWasm = useCallback(
        (rawText: string, targetFramework?: TargetFramework) => {
            useEditorStore.getState().setIsCompilingWasm(true);
            useEditorStore.getState().setWasmError(null);
            postMessage({
                type: "COMPILE_WASM_REQUEST",
                rawText: cleanPayloadText(rawText),
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendGetWasmStatus = useCallback(() => {
        postMessage({
            type: "GET_WASM_STATUS_REQUEST",
        });
    }, [postMessage]);

    const sendImportAsset = useCallback(
        (
            assetName: string,
            assetType: "image" | "font",
            dataBase64?: string,
            sourcePath?: string
        ) => {
            postMessage({
                type: "IMPORT_ASSET_REQUEST",
                assetName,
                assetType,
                dataBase64,
                sourcePath,
            });
        },
        [postMessage]
    );

    const requestFrameworkSyncStatus = useCallback(() => {
        postMessage({
            type: "GET_FRAMEWORK_SYNC_STATUS_REQUEST",
        });
    }, [postMessage]);

    const sendCrdtDelta = useCallback(
        (deltaBase64: string, stateVectorBase64?: string, summary?: string) => {
            postMessage({
                type: "CRDT_DELTA_CHANGE",
                deltaBase64,
                stateVectorBase64,
                summary,
            });
        },
        [postMessage]
    );

    const sendCrdtSyncRequest = useCallback(
        (stateVectorBase64?: string) => {
            postMessage({
                type: "CRDT_SYNC_REQUEST",
                stateVectorBase64,
            });
        },
        [postMessage]
    );

    const sendJumpToCode = useCallback(
        (nodeId: string) => {
            postMessage({
                type: "JUMP_TO_CODE",
                nodeId,
            });
        },
        [postMessage]
    );

    const requestBindingCompletions = useCallback(
        (prefix: string) => {
            const requestId = `bind_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            postMessage({
                type: "REQUEST_BINDING_COMPLETIONS",
                requestId,
                prefix,
            });
        },
        [postMessage]
    );

    const sendToggleHotReload = useCallback(
        (enabled: boolean, mode: "check" | "run" = "check") => {
            postMessage({
                type: "TOGGLE_HOT_RELOAD",
                enabled,
                mode,
            });
        },
        [postMessage]
    );

    const sendExportTheme = useCallback(
        (rawText: string, outputDir?: string, targetFramework?: TargetFramework) => {
            useEditorStore.getState().setLastThemeExportResult(null);
            postMessage({
                type: "EXPORT_THEME_TO_DISK",
                rawText: cleanPayloadText(rawText),
                outputDir,
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendGenerateUiFromPrompt = useCallback(
        (
            prompt: string,
            mode: "replace" | "insert",
            targetParentId?: string,
            targetFramework?: TargetFramework
        ) => {
            const requestId = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            useEditorStore.getState().setAiGenerationState({
                isLoading: true,
                requestId,
                error: null,
                lastResult: null,
            });
            postMessage({
                type: "GENERATE_UI_FROM_PROMPT",
                requestId,
                prompt,
                mode,
                targetParentId,
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendCancelAiGeneration = useCallback(
        (requestId: string) => {
            useEditorStore.getState().setAiGenerationState({
                isLoading: false,
                requestId: null,
                error: null,
                lastResult: null,
            });
            postMessage({
                type: "CANCEL_AI_UI_GENERATION",
                requestId,
            });
        },
        [postMessage]
    );

    const sendOpenAiKeySettings = useCallback(() => {
        postMessage({ type: "OPEN_AI_KEY_SETTINGS" });
    }, [postMessage]);

    const sendOpenAiExtensionSettings = useCallback(() => {
        postMessage({ type: "OPEN_AI_EXTENSION_SETTINGS" });
    }, [postMessage]);

    const sendRestartDaemon = useCallback(() => {
        postMessage({ type: "RESTART_DAEMON" });
    }, [postMessage]);

    const sendShowDaemonLogs = useCallback(() => {
        postMessage({ type: "SHOW_DAEMON_LOGS" });
    }, [postMessage]);

    const sendRetryConnection = useCallback(() => {
        useEditorStore.getState().setIpcConnectionTimedOut(false);
        resetReadyHandshakeState();
        startReadyHandshake();
    }, []);

    const sendOpenWasmPreviewExternal = useCallback(
        (previewUrl: string, mode: "external" | "simple_browser" = "external") => {
            postMessage({
                type: "OPEN_WASM_PREVIEW_EXTERNAL",
                previewUrl,
                mode,
            });
        },
        [postMessage]
    );

    const sendExportWasmWebBundle = useCallback(
        (outputDir?: string, targetFramework?: TargetFramework) => {
            useEditorStore.getState().setWasmBundleExportResult(null);
            postMessage({
                type: "EXPORT_WASM_WEB_BUNDLE",
                outputDir,
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendStartLocalSyncServer = useCallback(() => {
        postMessage({ type: "START_LOCAL_SYNC_SERVER" });
    }, [postMessage]);

    const sendStopLocalSyncServer = useCallback(() => {
        postMessage({ type: "STOP_LOCAL_SYNC_SERVER" });
    }, [postMessage]);

    const sendOpenDocsUrl = useCallback(
        (url: string) => {
            postMessage({ type: "OPEN_DOCS_URL", url });
        },
        [postMessage]
    );

    const sendConfirmDiffPreview = useCallback(
        (previewId: string) => {
            postMessage({ type: "CONFIRM_DIFF_PREVIEW", previewId });
        },
        [postMessage]
    );

    const sendDiscardDiffPreview = useCallback(
        (previewId: string) => {
            postMessage({ type: "DISCARD_DIFF_PREVIEW", previewId });
        },
        [postMessage]
    );

    const sendExportAgentWireframe = useCallback(
        (
            rawText: string,
            destination: "clipboard" | "file",
            includeSnapshot = false,
            targetFramework?: TargetFramework,
            outputPath?: string
        ) => {
            postMessage({
                type: "EXPORT_AGENT_WIREFRAME_REQUEST",
                rawText: cleanPayloadText(rawText),
                destination,
                includeSnapshot,
                targetFramework,
                outputPath,
            });
        },
        [postMessage]
    );

    const sendCopyAgentFeedbackPrompt = useCallback(
        (rawText: string, targetFramework?: TargetFramework) => {
            postMessage({
                type: "COPY_AGENT_FEEDBACK_PROMPT",
                rawText: cleanPayloadText(rawText),
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendImportFigmaTokens = useCallback(
        (
            rawText: string,
            tokensJson: string,
            writeThemeFile = true,
            targetFramework?: TargetFramework
        ) => {
            useEditorStore.getState().setLastFigmaTokensImportResult(null);
            postMessage({
                type: "FIGMA_TOKENS_IMPORT_REQUEST",
                rawText: cleanPayloadText(rawText),
                tokensJson,
                writeThemeFile,
                targetFramework,
            });
        },
        [postMessage]
    );

    const sendSyncUndo = useCallback(() => {
        postMessage({ type: "SYNC_UNDO_REQUEST" });
    }, [postMessage]);

    const sendSyncRedo = useCallback(() => {
        postMessage({ type: "SYNC_REDO_REQUEST" });
    }, [postMessage]);

    return {
        sendDocumentChange,
        sendCrdtDelta,
        sendCrdtSyncRequest,
        sendSelectNode,
        sendValidateRequest,
        sendSwitchViewMode,
        sendRequestSave,
        sendGenerateCode,
        sendExportCode,
        sendExecuteCommand,
        sendImportFigma,
        sendCompileWasm,
        sendGetWasmStatus,
        sendImportAsset,
        requestFrameworkSyncStatus,
        sendJumpToCode,
        requestBindingCompletions,
        sendToggleHotReload,
        sendExportTheme,
        sendGenerateUiFromPrompt,
        sendCancelAiGeneration,
        sendOpenAiKeySettings,
        sendOpenAiExtensionSettings,
        sendRestartDaemon,
        sendShowDaemonLogs,
        sendRetryConnection,
        sendOpenWasmPreviewExternal,
        sendExportWasmWebBundle,
        sendStartLocalSyncServer,
        sendStopLocalSyncServer,
        sendOpenDocsUrl,
        sendConfirmDiffPreview,
        sendDiscardDiffPreview,
        sendExportAgentWireframe,
        sendCopyAgentFeedbackPrompt,
        sendImportFigmaTokens,
        sendSyncUndo,
        sendSyncRedo,
    };
}
