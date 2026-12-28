import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import {
    type AstPatchedFromCodePayload,
    type CreateTeamPresetRequest,
    type DaemonStatus,
    type DaemonValidationResult,
    type ExtensionToWebviewMessage,
    type ProposedFileDiff,
    type ResolvedAssetItem,
    type RuxDocument,
    type SyncMode,
    type TargetFramework,
    type TargetLanguage,
    type TeamPreset,
    type WebviewToExtensionMessage,
    isAllowedDocsUrl,
    parseRuxDocument,
    parseRuxDocumentWithError,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import type { DaemonClient } from "../daemon/DaemonClient";
import type {
    SyncServerManager,
    SyncServerStatus,
} from "../daemon/SyncServerManager";
import { SmartDebounceController } from "./DebounceQueue";
import { AsyncEditQueue } from "./EditQueue";
import {
    isPathContainedInRoots,
    resolveAssetPath,
    resolveAstAssets,
} from "./AssetResolver";
import {
    buildPreviewUri,
    type DiffPreviewContentProvider,
} from "./DiffPreviewContentProvider";
import { DiffPreviewCoordinator } from "./DiffPreviewService";
import {
    extractNodeHandlerNames,
    findNodeLineInRustCode,
    findNodeLineInRuxText,
} from "./CodeJumpResolver";
import { resolveWorkspaceBindingCompletions } from "./BindingCompletionService";
import { HotReloadService } from "./HotReloadService";
import { writeThemeFileValidated } from "./ThemeExporter";
import {
    type AiProvider,
    AiUiGeneratorService,
} from "./AiUiGeneratorService";
import {
    checkWasmCompileTrust,
    exportWasmWebBundleValidated,
    isLocalPreviewUrlSafe,
    shouldRefreshWebviewCspForUrl,
} from "./WasmPreviewCoordinator";

export interface RuxDocumentManagerOptions {
    readonly secrets?: vscode.SecretStorage;
    readonly outputChannel?: vscode.OutputChannel;
    readonly syncServerManager?: SyncServerManager;
    readonly diffContentProvider?: DiffPreviewContentProvider;
    readonly initialAllowedPreviewPorts?: ReadonlySet<number>;
    readonly refreshWebviewHtmlForPorts?: (ports: readonly number[]) => void;
}

export class RuxDocumentManager implements vscode.Disposable {
    private isDisposed: boolean = false;
    private lastSentText: string = "";
    private readonly recentWriteHashes = new Set<string>();
    private readonly writeHashTimers = new Set<NodeJS.Timeout>();
    private revision: number = 0;
    private validationDebounceTimer: NodeJS.Timeout | null = null;
    private readonly documentDebouncer = new SmartDebounceController<string>(300);
    private readonly editQueue = new AsyncEditQueue();
    private readonly hotReloadService: HotReloadService;
    private readonly aiGeneratorService: AiUiGeneratorService;
    private readonly allowedPreviewPorts: Set<number>;
    private readonly outputChannel?: vscode.OutputChannel;
    private readonly syncServerManager?: SyncServerManager;
    private readonly diffContentProvider?: DiffPreviewContentProvider;
    private readonly diffCoordinator = new DiffPreviewCoordinator();
    private lastSyncedRuxText: string | null = null;
    private readonly refreshWebviewHtmlForPorts?: (ports: readonly number[]) => void;
    private pendingWasmPreviewResult: Extract<
        ExtensionToWebviewMessage,
        { type: "WASM_PREVIEW_RESULT" }
    > | null = null;
    private readonly disposables: vscode.Disposable[] = [];

    constructor(
        private readonly document: vscode.TextDocument,
        private readonly webviewPanel: vscode.WebviewPanel,
        private readonly daemonClient: DaemonClient,
        private readonly diagnosticCollection: vscode.DiagnosticCollection,
        options?: RuxDocumentManagerOptions
    ) {
        this.allowedPreviewPorts = new Set(options?.initialAllowedPreviewPorts ?? []);
        this.outputChannel = options?.outputChannel;
        this.syncServerManager = options?.syncServerManager;
        this.diffContentProvider = options?.diffContentProvider;
        this.refreshWebviewHtmlForPorts = options?.refreshWebviewHtmlForPorts;
        this.hotReloadService = new HotReloadService((payload) => {
            this.postMessage({
                type: "HOT_RELOAD_STATUS",
                payload,
            });
        });
        this.aiGeneratorService = new AiUiGeneratorService({
            getConfig: () => {
                const cfg = vscode.workspace.getConfiguration("ruxel");
                return {
                    provider: cfg.get<AiProvider>("ai.provider", "local"),
                    endpoint: cfg.get<string>(
                        "ai.endpoint",
                        "http://127.0.0.1:11434/v1/chat/completions"
                    ),
                    model: cfg.get<string>("ai.model", "llama3.2"),
                };
            },
            secrets: options?.secrets ?? {
                get: async () => undefined,
            },
        });
        this.setupListeners();
    }

    public getDocumentText(): string {
        return this.document.getText();
    }

    public getDocumentUri(): vscode.Uri {
        return this.document.uri;
    }

    public enqueueDocumentEdit<T>(task: () => Promise<T>): Promise<T> {
        return this.editQueue.enqueue(task);
    }

    private logIpc(message: string): void {
        if (this.outputChannel) {
            const timestamp = new Date().toISOString();
            this.outputChannel.appendLine(`[${timestamp}] [ipc] ${message}`);
        }
    }

    private setupListeners(): void {
        this.disposables.push(
            this.webviewPanel.webview.onDidReceiveMessage(
                (message: WebviewToExtensionMessage) => {
                    try {
                        this.handleWebviewMessage(message);
                    } catch (error) {
                        const msg = error instanceof Error ? error.stack || error.message : String(error);
                        this.logIpc(`ERROR handling message ${String((message as { type?: unknown })?.type)}: ${msg}`);
                    }
                }
            )
        );

        this.disposables.push(
            vscode.workspace.onDidChangeTextDocument((event) => {
                if (event.document.uri.toString() === this.document.uri.toString()) {
                    this.handleExternalDocumentChange();
                }
            })
        );

        this.disposables.push(
            this.daemonClient.onDidChangeStatus((status: DaemonStatus) => {
                this.postMessage({
                    type: "DAEMON_STATUS",
                    status,
                });
            })
        );

        if (this.syncServerManager) {
            this.disposables.push(
                this.syncServerManager.onDidChangeStatus((status: SyncServerStatus) => {
                    this.postSyncServerStatus(status);
                })
            );
        }

        this.disposables.push(
            this.daemonClient.onDidReceiveAstPatched((payload) => {
                void this.handleAstPatchedFromCode(payload);
            })
        );

        this.disposables.push(
            this.daemonClient.onDidReceiveAstParseError((payload) => {
                if (this.isDisposed) return;
                if (payload.rux_path) {
                    const currentFsPath = path.normalize(this.document.uri.fsPath).toLowerCase();
                    const payloadPath = path.normalize(payload.rux_path).toLowerCase();
                    if (currentFsPath !== payloadPath) return;
                }
                void vscode.window.showErrorMessage("Ruxel Studio: Syntax error detected. Visual sync paused until fixed.");
            })
        );

        this.disposables.push(
            vscode.workspace.onDidChangeConfiguration((event) => {
                if (this.isDisposed) {
                    return;
                }
                if (
                    event.affectsConfiguration("ruxel.collaboration.enabled") ||
                    event.affectsConfiguration("ruxel.defaultFramework") ||
                    event.affectsConfiguration("ruxel.syncMode")
                ) {
                    const cfg = this.getEditorConfig();
                    this.postMessage({
                        type: "CONFIG_UPDATE",
                        collaborationEnabled: cfg.collaborationEnabled,
                        defaultFramework: cfg.defaultFramework,
                        syncMode: cfg.syncMode,
                    });
                }
            })
        );
    }

    private getEditorConfig(): {
        collaborationEnabled: boolean;
        defaultFramework: TargetFramework;
        syncMode: SyncMode;
    } {
        const cfg = vscode.workspace.getConfiguration("ruxel");
        const collaborationEnabled = cfg.get<boolean>("collaboration.enabled", false);
        const defaultFramework = cfg.get<TargetFramework>("defaultFramework", "iced");
        const syncMode = cfg.get<SyncMode>("syncMode", "auto-apply");
        return {
            collaborationEnabled,
            defaultFramework,
            syncMode,
        };
    }

    private recordWrittenText(text: string): void {
        const normalized = text.replace(/\r\n/g, "\n");
        this.lastSentText = text;
        this.recentWriteHashes.add(normalized);
        const timer = setTimeout(() => {
            this.writeHashTimers.delete(timer);
            this.recentWriteHashes.delete(normalized);
        }, 1000);
        this.writeHashTimers.add(timer);
    }

    private handleWebviewMessage(message: WebviewToExtensionMessage): void {
        switch (message.type) {
            case "READY":
                this.logIpc(`READY received for ${path.basename(this.document.uri.fsPath)}`);
                this.sendInitialState();
                break;
            case "DOCUMENT_CHANGE":
                void this.applyWebviewDocumentChange(
                    message.rawText,
                    message.summary
                );
                break;
            case "CRDT_DELTA_CHANGE":
                void this.applyCrdtDeltaChange(
                    message.deltaBase64,
                    message.summary
                );
                break;
            case "CRDT_SYNC_REQUEST":
                void this.handleCrdtSyncRequest(message.stateVectorBase64);
                break;
            case "NODE_PATCH":
                break;
            case "VALIDATE_REQUEST":
                void this.runValidation(message.rawText);
                break;
            case "GENERATE_CODE_REQUEST":
                void this.generateCode(
                    message.existingController,
                    message.targetLanguage,
                    message.targetFramework
                );
                break;
            case "EXPORT_CODE_TO_DISK":
                void this.exportCodeToDisk(
                    message.outputDir,
                    message.targetLanguage,
                    message.targetFramework,
                    message.rawText
                );
                break;
            case "FIGMA_IMPORT_REQUEST":
                void this.importFigma(
                    message.figmaToken,
                    message.fileKeyOrUrl,
                    message.nodeId,
                    message.figmaJson
                );
                break;
            case "COMPILE_WASM_REQUEST":
                void this.compileWasm(message.rawText, message.targetFramework);
                break;
            case "GET_WASM_STATUS_REQUEST":
                void this.getWasmStatus();
                break;
            case "GET_FRAMEWORK_SYNC_STATUS_REQUEST":
                void this.getFrameworkSyncStatus();
                break;
            case "IMPORT_ASSET_REQUEST":
                void this.importAsset(
                    message.assetName,
                    message.assetType,
                    message.dataBase64,
                    message.sourcePath
                );
                break;
            case "RESOLVE_ASSETS_REQUEST":
                void this.handleResolveAssetsRequest(message.paths);
                break;
            case "SELECT_NODE":
                break;
            case "SWITCH_VIEW_MODE":
                break;
            case "REQUEST_SAVE":
                void this.handleRequestSave(message.rawText);
                break;
            case "EXECUTE_COMMAND":
                void this.executeCommand(message.command);
                break;
            case "FETCH_PRESETS":
                void this.handleFetchPresets(message.requestId, message.serverUrl);
                break;
            case "SAVE_PRESET":
                void this.handleSavePreset(message.preset, message.requestId, message.serverUrl);
                break;
            case "DELETE_PRESET":
                void this.handleDeletePreset(message.presetId, message.requestId, message.serverUrl);
                break;
            case "JUMP_TO_CODE":
                void this.jumpToCode(message.nodeId);
                break;
            case "REQUEST_BINDING_COMPLETIONS":
                void this.handleRequestBindingCompletions(
                    message.requestId,
                    message.prefix
                );
                break;
            case "TOGGLE_HOT_RELOAD":
                this.hotReloadService.toggle(
                    message.enabled,
                    path.dirname(this.document.uri.fsPath),
                    message.mode ?? "check"
                );
                break;
            case "EXPORT_THEME_TO_DISK":
                void this.exportThemeToDisk(
                    message.rawText,
                    message.outputDir,
                    message.targetFramework
                );
                break;
            case "GENERATE_UI_FROM_PROMPT":
                void this.handleGenerateUiFromPrompt(message);
                break;
            case "CANCEL_AI_UI_GENERATION":
                this.aiGeneratorService.cancel(message.requestId);
                break;
            case "OPEN_AI_KEY_SETTINGS":
                void vscode.commands.executeCommand("ruxel.setAiApiKey");
                break;
            case "OPEN_AI_EXTENSION_SETTINGS":
                void vscode.commands.executeCommand("workbench.action.openSettings", "ruxel.ai");
                break;
            case "RESTART_DAEMON":
                void this.handleRestartDaemon();
                break;
            case "SHOW_DAEMON_LOGS":
                this.daemonClient.showLogs();
                break;
            case "OPEN_WASM_PREVIEW_EXTERNAL":
                void this.openWasmPreviewExternal(message.previewUrl, message.mode);
                break;
            case "EXPORT_WASM_WEB_BUNDLE":
                void this.exportWasmWebBundle(
                    message.outputDir,
                    message.targetFramework
                );
                break;
            case "START_LOCAL_SYNC_SERVER":
                void this.handleStartLocalSyncServer();
                break;
            case "STOP_LOCAL_SYNC_SERVER":
                this.handleStopLocalSyncServer();
                break;
            case "OPEN_DOCS_URL":
                void this.handleOpenDocsUrl(message.url);
                break;
            case "CONFIRM_DIFF_PREVIEW":
                void this.handleConfirmDiffPreview(message.previewId);
                break;
            case "DISCARD_DIFF_PREVIEW":
                this.handleDiscardDiffPreview(message.previewId);
                break;
            case "EXPORT_AGENT_WIREFRAME_REQUEST":
                void this.exportAgentWireframe(
                    message.rawText,
                    message.destination,
                    Boolean(message.includeSnapshot),
                    message.targetFramework,
                    message.outputPath
                );
                break;
            case "COPY_AGENT_FEEDBACK_PROMPT":
                void this.copyAgentFeedbackPrompt(
                    message.rawText,
                    message.targetFramework
                );
                break;
            case "FIGMA_TOKENS_IMPORT_REQUEST":
                void this.importFigmaTokens(
                    message.rawText,
                    message.tokensJson,
                    Boolean(message.writeThemeFile),
                    message.targetFramework
                );
                break;
            case "SYNC_UNDO_REQUEST":
                void this.handleSyncHistory("undo");
                break;
            case "SYNC_REDO_REQUEST":
                void this.handleSyncHistory("redo");
                break;
            case "COPY_TO_CLIPBOARD":
                void this.handleCopyToClipboard(message.text);
                break;
        }
    }

    private postSyncServerStatus(status: SyncServerStatus): void {
        this.postMessage({
            type: "SYNC_SERVER_STATUS",
            state: status.state,
            url: status.url,
            pid: status.pid,
            error: status.error,
        });
    }

    private async handleStartLocalSyncServer(): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        if (!this.syncServerManager) {
            this.postSyncServerStatus({
                state: "error",
                url: "ws://127.0.0.1:4040/ws",
                error: "Local Sync Server manager is not available in this session.",
            });
            return;
        }
        const nextStatus = await this.syncServerManager.start();
        if (!this.isDisposed) {
            this.postSyncServerStatus(nextStatus);
        }
    }

    private handleStopLocalSyncServer(): void {
        if (this.isDisposed || !this.syncServerManager) {
            return;
        }
        const nextStatus = this.syncServerManager.stop();
        this.postSyncServerStatus(nextStatus);
    }

    private async handleCopyToClipboard(text: string): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        try {
            await vscode.env.clipboard.writeText(text);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.logIpc(`ERROR clipboard write failed: ${msg}`);
            this.postMessage({
                type: "ERROR",
                code: "CLIPBOARD_FAILED",
                message: `Failed to copy text to clipboard: ${msg}`,
            });
        }
    }

    private async handleOpenDocsUrl(url: string): Promise<void> {
        if (!isAllowedDocsUrl(url)) {
            this.logIpc(`Blocked disallowed docs URL: ${String(url)}`);
            return;
        }
        await vscode.env.openExternal(vscode.Uri.parse(url));
    }

    private async handleRestartDaemon(): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        await this.daemonClient.restart();
        if (!this.isDisposed) {
            this.postMessage({
                type: "DAEMON_STATUS",
                status: this.daemonClient.status,
            });
        }
    }

    private async handleSyncHistory(direction: "undo" | "redo"): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        const docKey = this.document.uri.fsPath;
        try {
            const outcome =
                direction === "undo"
                    ? await this.daemonClient.undoSync(docKey)
                    : await this.daemonClient.redoSync(docKey);

            let parsedDoc: RuxDocument | undefined;
            if (outcome.applied && outcome.rux_content) {
                const parsed = parseRuxDocument(outcome.rux_content);
                if (parsed) {
                    parsedDoc = parsed;
                    await this.applyTextEditWithoutEcho(outcome.rux_content);
                }
                const docDir = path.dirname(this.document.uri.fsPath);
                const allowedRoots = [
                    docDir,
                    ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
                ];
                for (const restoredPath of outcome.restored_files) {
                    if (!isPathContainedInRoots(restoredPath, allowedRoots)) {
                        this.logIpc(`Blocked out-of-root restored file: ${restoredPath}`);
                        continue;
                    }
                    const openDoc = vscode.workspace.textDocuments.find(
                        (d) =>
                            path.resolve(d.uri.fsPath).toLowerCase() ===
                            path.resolve(restoredPath).toLowerCase()
                    );
                    if (openDoc && fs.existsSync(restoredPath)) {
                        const diskText = fs.readFileSync(restoredPath, "utf8");
                        if (openDoc.getText() !== diskText) {
                            const wasDirty = openDoc.isDirty;
                            const fullRange = new vscode.Range(
                                openDoc.positionAt(0),
                                openDoc.positionAt(openDoc.getText().length)
                            );
                            const edit = new vscode.WorkspaceEdit();
                            edit.replace(openDoc.uri, fullRange, diskText);
                            await vscode.workspace.applyEdit(edit);
                            if (!wasDirty) {
                                await openDoc.save();
                            }
                        }
                    }
                }
            }

            this.postMessage({
                type: "SYNC_HISTORY_RESULT",
                direction,
                applied: outcome.applied,
                summary: outcome.summary,
                ruxContent: outcome.rux_content,
                document: parsedDoc,
                restoredFiles: outcome.restored_files,
                canUndo: outcome.can_undo,
                canRedo: outcome.can_redo,
            });
        } catch (err) {
            this.postMessage({
                type: "SYNC_HISTORY_RESULT",
                direction,
                applied: false,
                restoredFiles: [],
                canUndo: false,
                canRedo: false,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }

    private async applyTextEditWithoutEcho(nextText: string): Promise<void> {
        await this.enqueueDocumentEdit(async () => {
            if (this.isDisposed) {
                return false;
            }
            const currentText = this.document.getText();
            if (currentText === nextText) {
                return false;
            }
            this.recordWrittenText(nextText);
            const fullRange = new vscode.Range(
                this.document.positionAt(0),
                this.document.positionAt(currentText.length)
            );
            const edit = new vscode.WorkspaceEdit();
            edit.replace(this.document.uri, fullRange, nextText);
            return vscode.workspace.applyEdit(edit);
        });
    }

    private async importFigmaTokens(
        rawText: string,
        tokensJson: string,
        writeThemeFile: boolean,
        targetFramework?: TargetFramework
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        try {
            const result = await this.daemonClient.importFigmaTokens({
                content: rawText || this.document.getText(),
                tokens_json: tokensJson,
                target_framework: targetFramework,
            });

            let themeFilePath: string | undefined;
            if (writeThemeFile && result.theme_file?.content) {
                const docDir = path.dirname(this.document.uri.fsPath);
                const allowedRoots = [
                    docDir,
                    ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
                ];
                const targetFilename = path.basename(result.theme_file.filename || "theme.rs");
                if (!targetFilename || targetFilename === "." || targetFilename === "..") {
                    throw new Error(`Invalid theme output filename: ${result.theme_file.filename}`);
                }
                const fullPath = path.resolve(docDir, targetFilename);
                if (!isPathContainedInRoots(fullPath, allowedRoots)) {
                    throw new Error(`Theme output path outside authorized workspace root: ${fullPath}`);
                }

                const { syncMode } = this.getEditorConfig();
                const originalContent = fs.existsSync(fullPath)
                    ? fs.readFileSync(fullPath, "utf8")
                    : "";

                if (syncMode === "review-diff" && originalContent !== result.theme_file.content) {
                    this.supersedePendingDiffSessions();
                    const previewId = `diff_theme_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                    const fileDiff: ProposedFileDiff = {
                        path: fullPath,
                        relative_path: targetFilename,
                        original_content: originalContent,
                        proposed_content: result.theme_file.content,
                        unified_diff: "",
                        has_changes: true,
                    };
                    this.diffCoordinator.registerSession({
                        previewId,
                        outputDir: docDir,
                        ruxPath: this.document.uri.fsPath,
                        targetFramework,
                        files: [fileDiff],
                        allowedRoots,
                    });
                    if (this.diffContentProvider) {
                        const proposedUri = buildPreviewUri(previewId, targetFilename, "proposed");
                        this.diffContentProvider.setContent(proposedUri, result.theme_file.content);
                        if (!fs.existsSync(fullPath)) {
                            const originalUri = buildPreviewUri(previewId, targetFilename, "original");
                            this.diffContentProvider.setContent(originalUri, "");
                        }
                        const leftUri = fs.existsSync(fullPath)
                            ? vscode.Uri.file(fullPath)
                            : buildPreviewUri(previewId, targetFilename, "original");
                        await vscode.commands.executeCommand(
                            "vscode.diff",
                            leftUri,
                            proposedUri,
                            `Ruxel Diff: ${targetFilename}`
                        );
                    }
                    this.postMessage({
                        type: "DIFF_PREVIEW_PENDING",
                        previewId,
                        files: [fileDiff],
                        outputDir: docDir,
                        targetFramework,
                    });
                } else {
                    const writeResult = await writeThemeFileValidated(
                        docDir,
                        allowedRoots,
                        targetFilename,
                        result.theme_file.content
                    );
                    if (!writeResult.success) {
                        throw new Error(writeResult.error || "Failed to write theme file.");
                    }
                    themeFilePath = writeResult.filePath;
                }
            }

            this.postMessage({
                type: "FIGMA_TOKENS_IMPORT_RESULT",
                success: true,
                document: result.document,
                theme: result.theme,
                themeFile: result.theme_file,
                themeFilePath,
                importedCounts: result.imported_counts,
                warnings: result.warnings,
            });
        } catch (err) {
            this.postMessage({
                type: "FIGMA_TOKENS_IMPORT_RESULT",
                success: false,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }

    private async exportThemeToDisk(
        rawText: string,
        customOutputDir?: string,
        targetFramework?: TargetFramework
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }

        const docDir = path.dirname(this.document.uri.fsPath);
        const outputDir = customOutputDir
            ? path.isAbsolute(customOutputDir)
                ? customOutputDir
                : path.resolve(docDir, customOutputDir)
            : docDir;

        const allowedRoots = [
            docDir,
            ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
        ];

        if (!isPathContainedInRoots(outputDir, allowedRoots)) {
            const errorMsg = `Theme export path outside authorized workspace root: ${outputDir}`;
            void vscode.window.showErrorMessage(`Security Alert: ${errorMsg}`);
            this.postMessage({
                type: "EXPORT_THEME_RESULT",
                success: false,
                error: errorMsg,
            });
            return;
        }

        try {
            const contentToExport = rawText || this.document.getText();
            const generated = await this.daemonClient.generateTheme({
                content: contentToExport,
                target_framework: targetFramework,
            });

            const writeResult = await writeThemeFileValidated(
                outputDir,
                allowedRoots,
                generated.filename || "theme.rs",
                generated.content
            );

            if (!writeResult.success || !writeResult.filePath) {
                this.postMessage({
                    type: "EXPORT_THEME_RESULT",
                    success: false,
                    error: writeResult.error || "Failed to write theme file",
                });
                return;
            }

            this.postMessage({
                type: "EXPORT_THEME_RESULT",
                success: true,
                filePath: writeResult.filePath,
                filename: generated.filename,
                content: generated.content,
            });

            const openAction = "Open theme.rs";
            void vscode.window
                .showInformationMessage(
                    `Ruxel Studio: Exported ${generated.filename} to ${outputDir}`,
                    openAction
                )
                .then(async (selection) => {
                    if (selection === openAction && writeResult.filePath) {
                        try {
                            const targetUri = vscode.Uri.file(writeResult.filePath);
                            const doc = await vscode.workspace.openTextDocument(targetUri);
                            await vscode.window.showTextDocument(doc, {
                                viewColumn: vscode.ViewColumn.Beside,
                                preview: false,
                            });
                        } catch (openErr) {
                            this.outputChannel?.appendLine(
                                `[theme] Unable to open theme file: ${openErr instanceof Error ? openErr.message : String(openErr)}`
                            );
                        }
                    }
                });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            void vscode.window.showErrorMessage(`Failed to export theme: ${message}`);
            this.postMessage({
                type: "EXPORT_THEME_RESULT",
                success: false,
                error: message,
            });
        }
    }

    private async handleGenerateUiFromPrompt(
        message: Extract<WebviewToExtensionMessage, { type: "GENERATE_UI_FROM_PROMPT" }>
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        const result = await this.aiGeneratorService.generate({
            requestId: message.requestId,
            prompt: message.prompt,
            mode: message.mode,
            targetParentId: message.targetParentId,
            targetFramework: message.targetFramework,
        });
        if (this.isDisposed) {
            return;
        }
        this.postMessage({
            type: "AI_UI_GENERATION_RESULT",
            requestId: result.requestId,
            success: result.success,
            mode: result.mode,
            targetParentId: result.targetParentId,
            document: result.document,
            widgetNode: result.widgetNode,
            provider: result.provider,
            model: result.model,
            error: result.error,
        });
    }

    private async handleRequestBindingCompletions(
        requestId: string,
        prefix: string
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        try {
            const { items, source } = await resolveWorkspaceBindingCompletions(
                this.document.uri,
                prefix
            );
            this.postMessage({
                type: "BINDING_COMPLETIONS_RESULT",
                requestId,
                prefix,
                items,
                source,
            });
        } catch {
            this.postMessage({
                type: "BINDING_COMPLETIONS_RESULT",
                requestId,
                prefix,
                items: [],
                source: "fallback",
            });
        }
    }

    private async revealFileAtLocation(
        targetUri: vscode.Uri,
        line: number,
        character: number
    ): Promise<void> {
        const doc =
            targetUri.toString() === this.document.uri.toString()
                ? this.document
                : await vscode.workspace.openTextDocument(targetUri);
        const editor = await vscode.window.showTextDocument(doc, {
            viewColumn: vscode.ViewColumn.Beside,
            preview: false,
        });
        const clampedLine = Math.max(0, Math.min(line, Math.max(0, doc.lineCount - 1)));
        const lineText = doc.lineAt(clampedLine).text;
        const clampedChar = Math.max(0, Math.min(character, lineText.length));
        const startPos = new vscode.Position(clampedLine, clampedChar);
        const endPos = new vscode.Position(clampedLine, lineText.length);
        editor.selection = new vscode.Selection(startPos, endPos);
        editor.revealRange(
            new vscode.Range(startPos, endPos),
            vscode.TextEditorRevealType.InCenter
        );
    }

    public async jumpToCode(nodeId: string): Promise<void> {
        if (this.isDisposed || !nodeId) {
            return;
        }

        const ruxText = this.document.getText();
        const parsedDoc = parseRuxDocument(ruxText);
        const handlerNames = extractNodeHandlerNames(parsedDoc, nodeId);

        const docDir = path.dirname(this.document.uri.fsPath);
        const candidateRustPaths = [
            path.join(docDir, "ui_generated.rs"),
            path.join(docDir, "src", "ui_generated.rs"),
            path.join(docDir, "controller.rs"),
            path.join(docDir, "src", "controller.rs"),
        ];

        for (const rsPath of candidateRustPaths) {
            if (!fs.existsSync(rsPath)) {
                continue;
            }
            try {
                const rsContent = await fs.promises.readFile(rsPath, "utf-8");
                const rustLoc = findNodeLineInRustCode(rsContent, nodeId, handlerNames);
                if (rustLoc) {
                    await this.revealFileAtLocation(
                        vscode.Uri.file(rsPath),
                        rustLoc.line,
                        rustLoc.character
                    );
                    this.postMessage({
                        type: "JUMP_TO_CODE_RESULT",
                        nodeId,
                        found: true,
                        filePath: rsPath,
                        line: rustLoc.line + 1,
                    });
                    return;
                }
            } catch {
                continue;
            }
        }

        const ruxLoc = findNodeLineInRuxText(ruxText, nodeId);
        if (ruxLoc) {
            await this.revealFileAtLocation(
                this.document.uri,
                ruxLoc.line,
                ruxLoc.character
            );
            this.postMessage({
                type: "JUMP_TO_CODE_RESULT",
                nodeId,
                found: true,
                filePath: this.document.uri.fsPath,
                line: ruxLoc.line + 1,
            });
            return;
        }

        this.postMessage({
            type: "JUMP_TO_CODE_RESULT",
            nodeId,
            found: false,
        });
    }

    private resolvePresetsApiUrl(overrideServerUrl?: string): string {
        const rawUrl =
            overrideServerUrl ||
            vscode.workspace
                .getConfiguration("ruxel")
                .get<string>("collaboration.serverUrl", "ws://127.0.0.1:4040");
        try {
            const parsed = new URL(rawUrl);
            const protocol = parsed.protocol === "wss:" ? "https:" : "http:";
            return `${protocol}//${parsed.host}/api/presets`;
        } catch {
            return "http://127.0.0.1:4040/api/presets";
        }
    }

    private async handleFetchPresets(
        requestId?: string,
        serverUrl?: string
    ): Promise<void> {
        try {
            const resp = await fetch(this.resolvePresetsApiUrl(serverUrl));
            if (!resp.ok) {
                throw new Error(`Failed to fetch presets: ${resp.status}`);
            }
            const presets = (await resp.json()) as TeamPreset[];
            this.postMessage({
                type: "FETCH_PRESETS_RESULT",
                requestId,
                success: true,
                presets,
            });
        } catch (error) {
            this.postMessage({
                type: "FETCH_PRESETS_RESULT",
                requestId,
                success: false,
                error: error instanceof Error ? error.message : "Failed to load presets",
            });
        }
    }

    private async handleSavePreset(
        preset: CreateTeamPresetRequest,
        requestId?: string,
        serverUrl?: string
    ): Promise<void> {
        try {
            const resp = await fetch(this.resolvePresetsApiUrl(serverUrl), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(preset),
            });
            if (!resp.ok) {
                throw new Error(`Failed to save preset: ${resp.status}`);
            }
            const created = (await resp.json()) as TeamPreset;
            this.postMessage({
                type: "SAVE_PRESET_RESULT",
                requestId,
                success: true,
                preset: created,
            });
        } catch (error) {
            this.postMessage({
                type: "SAVE_PRESET_RESULT",
                requestId,
                success: false,
                error: error instanceof Error ? error.message : "Failed to save preset",
            });
        }
    }

    private async handleDeletePreset(
        presetId: string,
        requestId?: string,
        serverUrl?: string
    ): Promise<void> {
        try {
            const baseUrl = this.resolvePresetsApiUrl(serverUrl);
            const resp = await fetch(`${baseUrl}/${encodeURIComponent(presetId)}`, {
                method: "DELETE",
            });
            if (!resp.ok) {
                throw new Error(`Failed to delete preset: ${resp.status}`);
            }
            this.postMessage({
                type: "DELETE_PRESET_RESULT",
                requestId,
                success: true,
                presetId,
            });
        } catch (error) {
            this.postMessage({
                type: "DELETE_PRESET_RESULT",
                requestId,
                success: false,
                presetId,
                error: error instanceof Error ? error.message : "Failed to delete preset",
            });
        }
    }

    private async handleRequestSave(rawText?: string): Promise<void> {
        if (typeof rawText === "string" && rawText.trim().length > 0) {
            let textToSave = rawText;
            try {
                const parsed = JSON.parse(rawText);
                if (parsed && typeof parsed === "object") {
                    textToSave = serializeRuxDocument(parsed as Record<string, unknown>);
                }
            } catch (parseErr) {
                this.outputChannel?.appendLine(
                    `[save] Keeping raw document text after JSON parse failure: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
                );
            }
            await this.applyWebviewDocumentChange(textToSave, "Save Document");
        }
        const saved = await this.document.save();
        this.postMessage({
            type: "SAVE_COMPLETE",
            success: saved,
        });
    }

    private sendInitialState(): void {
        try {
            const rawText = this.document.getText();
            this.lastSentText = rawText;
            const parsed = parseRuxDocumentWithError(rawText);
            const { collaborationEnabled, defaultFramework, syncMode } = this.getEditorConfig();

            this.postMessage({
                type: "DOCUMENT_INIT",
                uri: this.document.uri.toString(),
                document: parsed.document,
                rawText,
                isDirty: this.document.isDirty,
                isReadOnly: false,
                documentStatus: parsed.status,
                parseError: parsed.parseError,
                collaborationEnabled,
                defaultFramework,
                syncMode,
            });

            this.postMessage({
                type: "DAEMON_STATUS",
                status: this.daemonClient.status,
            });

            this.postMessage({
                type: "CONFIG_UPDATE",
                collaborationEnabled,
                defaultFramework,
                syncMode,
            });

            this.postSyncServerStatus(
                this.syncServerManager?.getStatus() ?? {
                    state: "stopped",
                    url: "ws://127.0.0.1:4040/ws",
                }
            );

            this.logIpc(
                `Sent DOCUMENT_INIT (status=${parsed.status}) & DAEMON_STATUS (status=${this.daemonClient.status}) for ${path.basename(this.document.uri.fsPath)}`
            );

            const docDir = path.dirname(this.document.uri.fsPath);
            void this.daemonClient.ensureStarted().then(() => {
                if (this.isDisposed) {
                    return;
                }
                this.postMessage({
                    type: "DAEMON_STATUS",
                    status: this.daemonClient.status,
                });
                if (this.daemonClient.status === "connected") {
                    void this.daemonClient.watchTarget({
                        watch_dir: docDir,
                        rux_path: this.document.uri.fsPath,
                    });
                    if (parsed.status === "loaded") {
                        void this.daemonClient.crdtSync({
                            rux_path: this.document.uri.fsPath,
                        });
                        void this.runValidation(rawText);
                    }
                }
            });

            if (parsed.status === "empty") {
                this.diagnosticCollection.delete(this.document.uri);
                this.postMessage({
                    type: "VALIDATION_RESULT",
                    result: { valid: true, errors: [] },
                });
            } else if (parsed.status === "loaded") {
                void this.runValidation(rawText);
                void this.resolveAndSendAssets(parsed.document);
            }

            if (this.pendingWasmPreviewResult) {
                const pending = this.pendingWasmPreviewResult;
                this.pendingWasmPreviewResult = null;
                this.postMessage(pending);
            }
        } catch (error) {
            const msg = error instanceof Error ? error.stack || error.message : String(error);
            this.logIpc(`ERROR in sendInitialState for ${path.basename(this.document.uri.fsPath)}: ${msg}`);
        }
    }

    private handleExternalDocumentChange(): void {
        const currentText = this.document.getText();
        const normalizedCurrent = currentText.replace(/\r\n/g, "\n");
        const normalizedLast = this.lastSentText.replace(/\r\n/g, "\n");
        if (normalizedCurrent === normalizedLast || this.recentWriteHashes.has(normalizedCurrent)) {
            return;
        }

        const docUriKey = this.document.uri.toString();
        this.documentDebouncer.schedule(
            docUriKey,
            currentText,
            (debouncedText) => {
                if (this.isDisposed) {
                    return;
                }

                const freshText = this.document.getText();
                const normalizedFresh = freshText.replace(/\r\n/g, "\n");
                const normalizedDebounced = debouncedText.replace(/\r\n/g, "\n");

                if (normalizedFresh !== normalizedDebounced) {
                    return;
                }
                if (
                    normalizedFresh === this.lastSentText.replace(/\r\n/g, "\n") ||
                    this.recentWriteHashes.has(normalizedFresh)
                ) {
                    return;
                }

                this.lastSentText = freshText;
                this.revision++;

                const parsed = parseRuxDocumentWithError(freshText);

                this.postMessage({
                    type: "DOCUMENT_UPDATE",
                    rawText: freshText,
                    document: parsed.document,
                    revision: this.revision,
                    documentStatus: parsed.status,
                    parseError: parsed.parseError,
                });

                if (parsed.status === "empty") {
                    this.diagnosticCollection.delete(this.document.uri);
                    this.postMessage({
                        type: "VALIDATION_RESULT",
                        result: { valid: true, errors: [] },
                    });
                } else {
                    this.scheduleValidation(freshText);
                    void this.resolveAndSendAssets(parsed.document);
                }
            },
            300
        );
    }

    private async handleAstPatchedFromCode(
        payload: AstPatchedFromCodePayload
    ): Promise<void> {
        if (this.isDisposed) return;
        if (!payload.rux_path) return;
        const currentFsPath = path.normalize(this.document.uri.fsPath).toLowerCase();
        const payloadPath = path.normalize(payload.rux_path).toLowerCase();
        if (currentFsPath !== payloadPath) return;
        
        if (this.document.isDirty) {
            void vscode.window.showWarningMessage(
                "Ruxel Studio: Reverse synchronization paused. Save your active .rux changes first to prevent overwriting."
            );
            return;
        }

        this.documentDebouncer.cancel(this.document.uri.toString());

        const newRawText = JSON.stringify(payload.document, null, 2);
        const applied = await this.enqueueDocumentEdit(async () => {
            if (this.isDisposed) {
                return false;
            }
            const currentText = this.document.getText();
            if (newRawText === currentText) {
                return false;
            }
            this.recordWrittenText(newRawText);
            const entireRange = new vscode.Range(
                this.document.positionAt(0),
                this.document.positionAt(currentText.length)
            );
            const edit = new vscode.WorkspaceEdit();
            edit.replace(this.document.uri, entireRange, newRawText);
            return vscode.workspace.applyEdit(edit);
        });

        if (!applied) {
            return;
        }

        this.postMessage({
            type: "AST_UPDATED_FROM_CODE",
            document: payload.document,
            rawText: newRawText,
            changedFile: payload.changed_file,
            timestamp: payload.timestamp,
            patches: payload.patches,
        });
        void this.resolveAndSendAssets(payload.document);
    }

    private async applyWebviewDocumentChange(
        newText: string,
        _summary?: string
    ): Promise<void> {
        this.documentDebouncer.cancel(this.document.uri.toString());

        await this.enqueueDocumentEdit(async () => {
            if (this.isDisposed) {
                return;
            }
            const currentText = this.document.getText();
            const normalizedNew = newText.replace(/\r\n/g, "\n");
            const normalizedDoc = currentText.replace(/\r\n/g, "\n");
            if (normalizedNew === normalizedDoc) {
                return;
            }

            this.recordWrittenText(newText);
            const entireRange = new vscode.Range(
                this.document.positionAt(0),
                this.document.positionAt(currentText.length)
            );

            const edit = new vscode.WorkspaceEdit();
            edit.replace(this.document.uri, entireRange, newText);

            const applied = await vscode.workspace.applyEdit(edit);
            if (!applied) {
                console.error(
                    `Failed to apply edit from webview to ${this.document.uri.fsPath}`
                );
            }
        });

        this.scheduleValidation(newText);
        try {
            const parsed = JSON.parse(newText) as RuxDocument;
            void this.resolveAndSendAssets(parsed);
        } catch (parseErr) {
            this.outputChannel?.appendLine(
                `[assets] Skipping asset resolution for invalid JSON: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`
            );
        }
    }

    private async applyCrdtDeltaChange(
        deltaBase64: string,
        _summary?: string
    ): Promise<void> {
        this.documentDebouncer.cancel(this.document.uri.toString());

        try {
            const result = await this.daemonClient.crdtApplyDelta({
                rux_path: this.document.uri.fsPath,
                delta_base64: deltaBase64,
            });

            if (result.success && result.updated_ast) {
                const serialized = serializeRuxDocument(result.updated_ast);
                await this.enqueueDocumentEdit(async () => {
                    if (this.isDisposed) {
                        return;
                    }
                    const currentText = this.document.getText();
                    if (
                        serialized.replace(/\r\n/g, "\n") ===
                        currentText.replace(/\r\n/g, "\n")
                    ) {
                        return;
                    }
                    this.recordWrittenText(serialized);
                    const entireRange = new vscode.Range(
                        this.document.positionAt(0),
                        this.document.positionAt(currentText.length)
                    );
                    const edit = new vscode.WorkspaceEdit();
                    edit.replace(this.document.uri, entireRange, serialized);
                    await vscode.workspace.applyEdit(edit);
                });

                this.scheduleValidation(serialized);
            }
        } catch (error) {
            console.warn("Failed to apply CRDT delta in daemon:", error);
        }
    }

    private async handleCrdtSyncRequest(
        stateVectorBase64?: string
    ): Promise<void> {
        try {
            const result = await this.daemonClient.crdtSync({
                rux_path: this.document.uri.fsPath,
                state_vector_base64: stateVectorBase64,
            });

            this.postMessage({
                type: "CRDT_SYNC_RESPONSE",
                deltaBase64: result.delta_base64,
                stateVectorBase64: result.state_vector_base64,
            });
        } catch (error) {
            console.warn("Failed to sync CRDT state with daemon:", error);
        }
    }

    private scheduleValidation(content: string): void {
        if (this.validationDebounceTimer) {
            clearTimeout(this.validationDebounceTimer);
        }

        this.validationDebounceTimer = setTimeout(() => {
            this.validationDebounceTimer = null;
            void this.runValidation(content);
        }, 300);
    }

    public async runValidation(content: string): Promise<void> {
        if (this.isDisposed) {
            return;
        }

        const result: DaemonValidationResult = await this.daemonClient.validate(
            content
        );

        this.updateVsCodeDiagnostics(result);

        this.postMessage({
            type: "VALIDATION_RESULT",
            result,
        });
    }

    private resolveControllerFilename(
        targetLanguage?: TargetLanguage,
        targetFramework?: TargetFramework
    ): string {
        if (targetFramework === "fyne" || targetLanguage === "go") {
            return "controller.go";
        }
        if (targetFramework === "flet" || targetLanguage === "python") {
            return "controller.py";
        }
        return "controller.rs";
    }

    public async generateCode(
        existingControllerOverride?: string,
        targetLanguage?: TargetLanguage,
        targetFramework?: TargetFramework
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }

        const ctrlFileName = this.resolveControllerFilename(
            targetLanguage,
            targetFramework
        );

        let existingController = existingControllerOverride;
        if (!existingController) {
            const docDir = path.dirname(this.document.uri.fsPath);
            const controllerFile = path.join(docDir, ctrlFileName);
            if (fs.existsSync(controllerFile)) {
                try {
                    existingController = fs.readFileSync(controllerFile, "utf-8");
                } catch {
                    existingController = undefined;
                }
            }
        }

        try {
            const result = await this.daemonClient.generateCode({
                content: this.document.getText(),
                existing_controller: existingController,
                target_language: targetLanguage,
                target_framework: targetFramework,
            });
            this.postMessage({
                type: "GENERATE_CODE_RESULT",
                result,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.postMessage({
                type: "ERROR",
                code: "CODEGEN_FAILED",
                message,
            });
        }
    }

    public async exportCodeToDisk(
        customOutputDir?: string,
        targetLanguage?: TargetLanguage,
        targetFramework?: TargetFramework,
        rawTextOverride?: string
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }

        const docDir = path.dirname(this.document.uri.fsPath);
        const outputDir = customOutputDir
            ? path.isAbsolute(customOutputDir)
                ? customOutputDir
                : path.resolve(docDir, customOutputDir)
            : docDir;

        const allowedRoots = [
            docDir,
            ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
        ];

        if (!isPathContainedInRoots(outputDir, allowedRoots)) {
            const errorMsg = `Export path outside of authorized workspace root: ${outputDir}`;
            void vscode.window.showErrorMessage(`Security Alert: ${errorMsg}`);
            this.postMessage({
                type: "ERROR",
                code: "UNAUTHORIZED_PATH",
                message: errorMsg,
            });
            return;
        }

        const frameworkLabel = targetFramework
            ? targetFramework.toUpperCase()
            : targetLanguage === "go"
            ? "GO FYNE"
            : targetLanguage === "python"
            ? "PYTHON FLET"
            : "RUST";

        try {
            const contentToExport = rawTextOverride || this.document.getText();
            const { syncMode } = this.getEditorConfig();
            if (syncMode === "review-diff") {
                await this.openExportDiffPreview({
                    content: contentToExport,
                    outputDir,
                    allowedRoots,
                    targetLanguage,
                    targetFramework,
                    frameworkLabel,
                });
                return;
            }
            const result = await this.daemonClient.exportCode({
                content: contentToExport,
                output_dir: outputDir,
                rux_path: this.document.uri.fsPath,
                target_language: targetLanguage,
                target_framework: targetFramework,
            });
            this.lastSyncedRuxText = contentToExport;

            void this.daemonClient.watchTarget({
                watch_dir: outputDir,
                rux_path: this.document.uri.fsPath,
                target_framework: targetFramework,
            });

            this.postMessage({
                type: "EXPORT_CODE_RESULT",
                result,
            });
            const openAction = "Open View File";
            void vscode.window
                .showInformationMessage(
                    `Ruxel Studio: Exported ${frameworkLabel} code to ${outputDir}`,
                    openAction
                )
                .then(async (selection) => {
                    if (selection === openAction && result.ui_generated_path) {
                        try {
                            const targetUri = vscode.Uri.file(result.ui_generated_path);
                            const doc = await vscode.workspace.openTextDocument(targetUri);
                            await vscode.window.showTextDocument(doc, {
                                viewColumn: vscode.ViewColumn.Beside,
                                preview: false,
                            });
                        } catch (openErr) {
                            this.outputChannel?.appendLine(
                                `[export] Unable to open generated view file: ${openErr instanceof Error ? openErr.message : String(openErr)}`
                            );
                        }
                    }
                });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            void vscode.window.showErrorMessage(
                `Failed to export ${frameworkLabel} code: ${message}`
            );
            this.postMessage({
                type: "ERROR",
                code: "EXPORT_FAILED",
                message,
            });
        }
    }

    private async openExportDiffPreview(params: {
        readonly content: string;
        readonly outputDir: string;
        readonly allowedRoots: readonly string[];
        readonly targetLanguage?: TargetLanguage;
        readonly targetFramework?: TargetFramework;
        readonly frameworkLabel: string;
    }): Promise<void> {
        const preview = await this.daemonClient.previewExportDiff({
            content: params.content,
            output_dir: params.outputDir,
            rux_path: this.document.uri.fsPath,
            target_language: params.targetLanguage,
            target_framework: params.targetFramework,
        });

        const changedFiles: readonly ProposedFileDiff[] = preview.files.filter(
            (file) => file.has_changes
        );

        if (changedFiles.length === 0) {
            void vscode.window.showInformationMessage(
                `Ruxel Studio: ${params.frameworkLabel} output is already up to date.`
            );
            return;
        }

        this.supersedePendingDiffSessions();
        const previewId = `diff_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        this.diffCoordinator.registerSession({
            previewId,
            outputDir: params.outputDir,
            ruxPath: this.document.uri.fsPath,
            targetFramework: params.targetFramework,
            files: changedFiles,
            allowedRoots: params.allowedRoots,
        });

        const primaryFile = changedFiles[0];
        if (this.diffContentProvider) {
            for (const file of changedFiles) {
                const proposedUri = buildPreviewUri(
                    previewId,
                    file.relative_path,
                    "proposed"
                );
                this.diffContentProvider.setContent(
                    proposedUri,
                    file.proposed_content
                );
                if (!fs.existsSync(file.path)) {
                    const originalUri = buildPreviewUri(
                        previewId,
                        file.relative_path,
                        "original"
                    );
                    this.diffContentProvider.setContent(originalUri, "");
                }
            }

            const leftUri = fs.existsSync(primaryFile.path)
                ? vscode.Uri.file(primaryFile.path)
                : buildPreviewUri(previewId, primaryFile.relative_path, "original");
            const rightUri = buildPreviewUri(
                previewId,
                primaryFile.relative_path,
                "proposed"
            );
            await vscode.commands.executeCommand(
                "vscode.diff",
                leftUri,
                rightUri,
                `Ruxel Patch Preview: ${primaryFile.relative_path}`,
                { viewColumn: vscode.ViewColumn.Beside, preview: true }
            );
        }

        this.postMessage({
            type: "DIFF_PREVIEW_PENDING",
            previewId,
            files: changedFiles,
            outputDir: params.outputDir,
            targetFramework: params.targetFramework,
        });

        const applyAction = "Apply Changes";
        const discardAction = "Discard";
        void vscode.window
            .showInformationMessage(
                `Ruxel Studio: ${changedFiles.length} file(s) ready to update (${params.frameworkLabel}).`,
                applyAction,
                discardAction
            )
            .then((choice) => {
                if (!this.diffCoordinator.getSession(previewId)) {
                    return;
                }
                if (choice === applyAction) {
                    void this.handleConfirmDiffPreview(previewId);
                } else if (choice === discardAction) {
                    this.handleDiscardDiffPreview(previewId);
                }
            });
    }

    private cleanupPreviewUris(
        previewId: string,
        files: readonly ProposedFileDiff[]
    ): void {
        if (!this.diffContentProvider) {
            return;
        }
        for (const file of files) {
            this.diffContentProvider.deleteContent(
                buildPreviewUri(previewId, file.relative_path, "original")
            );
            this.diffContentProvider.deleteContent(
                buildPreviewUri(previewId, file.relative_path, "proposed")
            );
        }
    }

    private supersedePendingDiffSessions(): void {
        const docPath = this.document.uri.fsPath;
        for (const existing of this.diffCoordinator.listSessions()) {
            if (existing.ruxPath === docPath) {
                this.diffCoordinator.discardSession(existing.previewId);
                this.cleanupPreviewUris(existing.previewId, existing.files);
            }
        }
    }

    private async handleConfirmDiffPreview(previewId: string): Promise<void> {
        const session = this.diffCoordinator.getSession(previewId);
        if (!session) {
            return;
        }
        const applyResult = await this.diffCoordinator.applySession(previewId);
        this.cleanupPreviewUris(previewId, session.files);

        if (applyResult.applied) {
            const currentRuxText = this.document.getText();
            try {
                await this.daemonClient.recordSyncHistory({
                    doc_key: this.document.uri.fsPath,
                    summary: "Apply diff preview",
                    rux_before: this.lastSyncedRuxText ?? currentRuxText,
                    rux_after: currentRuxText,
                    files: session.files.map((file) => ({
                        path: file.path,
                        before: file.original_content.length > 0 ? file.original_content : null,
                        after: file.proposed_content,
                    })),
                });
            } catch (histErr) {
                this.outputChannel?.appendLine(
                    `[history] Failed to record diff preview history: ${histErr instanceof Error ? histErr.message : String(histErr)}`
                );
            }
            this.lastSyncedRuxText = currentRuxText;
            void this.daemonClient.watchTarget({
                watch_dir: session.outputDir,
                rux_path: this.document.uri.fsPath,
                target_framework: session.targetFramework,
            });
            this.postMessage({
                type: "DIFF_PREVIEW_RESOLVED",
                previewId,
                applied: true,
                message: `Applied ${applyResult.writtenPaths.length} file(s).`,
            });
            void vscode.window.showInformationMessage(
                `Ruxel Studio: Applied patch to ${applyResult.writtenPaths.length} file(s).`
            );
        } else {
            this.postMessage({
                type: "DIFF_PREVIEW_RESOLVED",
                previewId,
                applied: false,
                message: applyResult.error,
            });
            void vscode.window.showErrorMessage(
                `Ruxel Studio: Failed to apply patch: ${applyResult.error ?? "unknown error"}`
            );
        }
    }

    private handleDiscardDiffPreview(previewId: string): void {
        const session = this.diffCoordinator.getSession(previewId);
        if (!session) {
            return;
        }
        this.diffCoordinator.discardSession(previewId);
        this.cleanupPreviewUris(previewId, session.files);
        this.postMessage({
            type: "DIFF_PREVIEW_RESOLVED",
            previewId,
            applied: false,
            message: "Diff preview discarded without modifying files.",
        });
        void vscode.window.showInformationMessage(
            "Ruxel Studio: Discarded pending code patch."
        );
    }

    public async exportAgentWireframe(
        rawText: string,
        destination: "clipboard" | "file",
        includeSnapshot: boolean,
        targetFramework?: TargetFramework,
        customOutputPath?: string
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        try {
            const content = rawText || this.document.getText();
            const bundle = await this.daemonClient.exportAgentWireframe({
                content,
                target_framework: targetFramework,
            });

            if (destination === "clipboard") {
                const payload = includeSnapshot
                    ? `${bundle.json}\n\n${bundle.svg_snapshot}`
                    : bundle.json;
                await vscode.env.clipboard.writeText(payload);
                this.postMessage({
                    type: "EXPORT_AGENT_WIREFRAME_RESULT",
                    success: true,
                    destination: "clipboard",
                    json: bundle.json,
                });
                void vscode.window.showInformationMessage(
                    `Ruxel Studio: Copied agent wireframe (~${bundle.token_count_estimate} tokens) to clipboard.`
                );
                return;
            }

            const docDir = path.dirname(this.document.uri.fsPath);
            const allowedRoots = [
                docDir,
                ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
            ];
            const jsonPath = customOutputPath?.trim()
                ? path.isAbsolute(customOutputPath)
                    ? customOutputPath
                    : path.resolve(docDir, customOutputPath)
                : path.join(docDir, ".ruxel-agent-wireframe.json");

            if (!isPathContainedInRoots(jsonPath, allowedRoots)) {
                throw new Error(`Output path outside allowed workspace roots: ${jsonPath}`);
            }

            await fs.promises.mkdir(path.dirname(jsonPath), { recursive: true });
            await fs.promises.writeFile(jsonPath, bundle.json, "utf-8");
            let snapshotPath: string | undefined;
            if (includeSnapshot) {
                snapshotPath = path.join(docDir, ".ruxel-wireframe-snapshot.svg");
                if (!isPathContainedInRoots(snapshotPath, allowedRoots)) {
                    throw new Error(`Snapshot path outside allowed workspace roots: ${snapshotPath}`);
                }
                await fs.promises.writeFile(snapshotPath, bundle.svg_snapshot, "utf-8");
            }

            this.postMessage({
                type: "EXPORT_AGENT_WIREFRAME_RESULT",
                success: true,
                destination: "file",
                filePath: jsonPath,
                snapshotPath,
                json: bundle.json,
            });
            void vscode.window.showInformationMessage(
                `Ruxel Studio: Exported agent wireframe to ${path.basename(jsonPath)}${snapshotPath ? " + SVG snapshot" : ""}.`
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.postMessage({
                type: "EXPORT_AGENT_WIREFRAME_RESULT",
                success: false,
                destination,
                error: msg,
            });
            void vscode.window.showErrorMessage(`Agent wireframe export failed: ${msg}`);
        }
    }

    private async copyAgentFeedbackPrompt(
        rawText: string,
        targetFramework?: TargetFramework
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }
        try {
            const docDir = path.dirname(this.document.uri.fsPath);
            const result = await this.daemonClient.buildAgentFeedbackPrompt({
                content: rawText || this.document.getText(),
                source_dir: docDir,
                rux_path: this.document.uri.fsPath,
                target_framework: targetFramework,
            });
            await vscode.env.clipboard.writeText(result.prompt);
            this.postMessage({
                type: "AGENT_FEEDBACK_PROMPT_RESULT",
                success: true,
                pinCount: result.pin_count,
                prompt: result.prompt,
            });
            void vscode.window.showInformationMessage(
                `Ruxel Studio: Copied AI feedback prompt with ${result.pin_count} active pin(s).`
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.postMessage({
                type: "AGENT_FEEDBACK_PROMPT_RESULT",
                success: false,
                pinCount: 0,
                error: msg,
            });
            void vscode.window.showErrorMessage(`Failed to build feedback prompt: ${msg}`);
        }
    }

    private async importFigma(
        figmaToken?: string,
        fileKeyOrUrl?: string,
        nodeId?: string,
        figmaJson?: string
    ): Promise<void> {
        try {
            this.postMessage({
                type: "FIGMA_IMPORT_PROGRESS",
                step: figmaJson ? "Ingesting Figma Plugin JSON..." : "Connecting to Figma REST API...",
                progress: 20,
            });

            const projectDir = path.dirname(this.document.uri.fsPath);
            const result = await this.daemonClient.importFigma({
                figma_token: figmaToken ?? "",
                file_key: fileKeyOrUrl ?? "",
                node_id: nodeId,
                project_dir: projectDir,
                figma_json: figmaJson,
            });

            this.postMessage({
                type: "FIGMA_IMPORT_PROGRESS",
                step: "Resolving Geometry & Building AST...",
                progress: 80,
            });

            const updatedRawText = JSON.stringify(result.document, null, 2);
            await this.applyWebviewDocumentChange(
                updatedRawText,
                `Import Figma frame (${result.imported_node_count} nodes)`
            );

            this.postMessage({
                type: "FIGMA_IMPORT_RESULT",
                success: true,
                result,
            });

            void vscode.window.showInformationMessage(
                `Successfully imported Figma frame with ${result.imported_node_count} widgets and ${result.assets_downloaded.length} assets.`
            );
        } catch (error) {
            const errorMessage =
                error instanceof Error ? error.message : String(error);
            this.postMessage({
                type: "FIGMA_IMPORT_RESULT",
                success: false,
                error: errorMessage,
            });
            void vscode.window.showErrorMessage(`Figma import failed: ${errorMessage}`);
        }
    }

    private updateVsCodeDiagnostics(result: DaemonValidationResult): void {
        if (result.valid || result.errors.length === 0) {
            this.diagnosticCollection.delete(this.document.uri);
            return;
        }

        const diagnostics: vscode.Diagnostic[] = result.errors.map((err) => {
            const line = Math.max(0, (err.line ?? 1) - 1);
            const column = Math.max(0, (err.column ?? 1) - 1);
            const range = new vscode.Range(line, column, line, column + 1);

            const diagnostic = new vscode.Diagnostic(
                range,
                err.message,
                vscode.DiagnosticSeverity.Error
            );
            diagnostic.source = "Ruxel Daemon";
            diagnostic.code = err.code;
            return diagnostic;
        });

        this.diagnosticCollection.set(this.document.uri, diagnostics);
    }

    private async executeCommand(
        command: "undo" | "redo" | "save" | "format"
    ): Promise<void> {
        switch (command) {
            case "undo":
                await vscode.commands.executeCommand("undo");
                break;
            case "redo":
                await vscode.commands.executeCommand("redo");
                break;
            case "save":
                await this.document.save();
                break;
            case "format":
                await this.formatDocument();
                break;
        }
    }

    public async formatDocument(): Promise<void> {
        try {
            const currentText = this.document.getText();
            const formatted = await this.daemonClient.format(currentText);
            await this.applyWebviewDocumentChange(formatted, "Format Document");
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            void vscode.window.showErrorMessage(
                `Failed to format .rux document: ${message}`
            );
        }
    }

    private async compileWasm(
        rawText: string,
        targetFramework?: TargetFramework
    ): Promise<void> {
        const trust = checkWasmCompileTrust(vscode.workspace.isTrusted);
        if (!trust.allowed) {
            this.postMessage({
                type: "WASM_PREVIEW_RESULT",
                success: false,
                targetFramework,
                error: trust.error,
            });
            return;
        }

        try {
            const result = await this.daemonClient.compileWasm({
                content: rawText,
                target_framework: targetFramework,
            });
            const payload: Extract<
                ExtensionToWebviewMessage,
                { type: "WASM_PREVIEW_RESULT" }
            > = {
                type: "WASM_PREVIEW_RESULT",
                success: result.success,
                previewUrl: result.preview_url,
                wasmSizeBytes: result.wasm_size_bytes,
                buildTimeMs: result.build_time_ms,
                log: result.log,
                targetFramework,
                autoOpenPreview: true,
            };

            const cspCheck = shouldRefreshWebviewCspForUrl(
                result.preview_url,
                this.allowedPreviewPorts
            );
            if (cspCheck.needsRefresh && cspCheck.port !== null && this.refreshWebviewHtmlForPorts) {
                if (rawText && rawText.replace(/\r\n/g, "\n") !== this.document.getText().replace(/\r\n/g, "\n")) {
                    await this.applyWebviewDocumentChange(rawText, "WASM Preview Sync");
                }
                this.allowedPreviewPorts.add(cspCheck.port);
                this.pendingWasmPreviewResult = {
                    ...payload,
                    cspRefreshed: true,
                };
                this.refreshWebviewHtmlForPorts(Array.from(this.allowedPreviewPorts));
                return;
            }

            this.postMessage(payload);
        } catch (error) {
            this.postMessage({
                type: "WASM_PREVIEW_RESULT",
                success: false,
                targetFramework,
                error: (error as Error).message,
            });
        }
    }

    private async getWasmStatus(): Promise<void> {
        try {
            const status = await this.daemonClient.getWasmPreviewStatus();
            const payload: Extract<
                ExtensionToWebviewMessage,
                { type: "WASM_PREVIEW_RESULT" }
            > = {
                type: "WASM_PREVIEW_RESULT",
                success: status.is_running,
                previewUrl: status.preview_url,
                buildTimeMs: status.last_build_time_ms,
            };
            const cspCheck = shouldRefreshWebviewCspForUrl(
                status.preview_url,
                this.allowedPreviewPorts
            );
            if (cspCheck.needsRefresh && cspCheck.port !== null && this.refreshWebviewHtmlForPorts) {
                this.allowedPreviewPorts.add(cspCheck.port);
                this.pendingWasmPreviewResult = {
                    ...payload,
                    cspRefreshed: true,
                };
                this.refreshWebviewHtmlForPorts(Array.from(this.allowedPreviewPorts));
                return;
            }
            this.postMessage(payload);
        } catch (error) {
            this.postMessage({
                type: "WASM_PREVIEW_RESULT",
                success: false,
                error: (error as Error).message,
            });
        }
    }

    private async openWasmPreviewExternal(
        previewUrl: string,
        mode: "external" | "simple_browser"
    ): Promise<void> {
        if (!isLocalPreviewUrlSafe(previewUrl)) {
            void vscode.window.showErrorMessage(
                `Blocked unsafe preview URL: ${previewUrl}`
            );
            return;
        }
        if (mode === "simple_browser") {
            await vscode.commands.executeCommand("simpleBrowser.show", previewUrl);
            return;
        }
        await vscode.env.openExternal(vscode.Uri.parse(previewUrl));
    }

    private async exportWasmWebBundle(
        customOutputDir?: string,
        targetFramework?: TargetFramework
    ): Promise<void> {
        if (this.isDisposed) {
            return;
        }

        const trust = checkWasmCompileTrust(vscode.workspace.isTrusted);
        if (!trust.allowed) {
            this.postMessage({
                type: "EXPORT_WASM_BUNDLE_RESULT",
                success: false,
                error: trust.error,
            });
            return;
        }

        const docDir = path.dirname(this.document.uri.fsPath);
        const outputDir = customOutputDir?.trim()
            ? path.isAbsolute(customOutputDir)
                ? customOutputDir
                : path.resolve(docDir, customOutputDir)
            : path.join(docDir, "wasm-bundle");

        const allowedRoots = [
            docDir,
            ...(vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
        ];

        try {
            await this.daemonClient.compileWasm({
                content: this.document.getText(),
                target_framework: targetFramework,
            });
            const bundle = await this.daemonClient.getWasmBundle();
            const exportResult = await exportWasmWebBundleValidated(
                outputDir,
                allowedRoots,
                {
                    html: bundle.html,
                    js: bundle.js,
                    wasmBase64: bundle.wasm_base64,
                }
            );
            this.postMessage({
                type: "EXPORT_WASM_BUNDLE_RESULT",
                success: exportResult.success,
                outputDir: exportResult.outputDir,
                files: exportResult.files,
                error: exportResult.error,
            });
            if (exportResult.success && exportResult.outputDir) {
                void vscode.window.showInformationMessage(
                    `Ruxel Studio: Exported static WASM web bundle to ${exportResult.outputDir}`
                );
            }
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this.postMessage({
                type: "EXPORT_WASM_BUNDLE_RESULT",
                success: false,
                error: msg,
            });
        }
    }

    private async getFrameworkSyncStatus(): Promise<void> {
        try {
            const result = await this.daemonClient.getFrameworkSyncStatus();
            this.postMessage({
                type: "FRAMEWORK_SYNC_STATUS_RESULT",
                result,
            });
        } catch (error) {
            this.postMessage({
                type: "ERROR",
                code: "FRAMEWORK_SYNC_STATUS_FAILED",
                message: (error as Error).message,
            });
        }
    }

    private async importAsset(
        assetName: string,
        assetType: "image" | "font",
        dataBase64?: string,
        sourcePath?: string
    ): Promise<void> {
        try {
            if (
                !assetName ||
                assetName.includes("/") ||
                assetName.includes("\\") ||
                assetName.includes("..") ||
                assetName.includes("\0")
            ) {
                throw new Error(`Invalid asset filename: ${assetName}`);
            }
            const workspaceFolder = vscode.workspace.getWorkspaceFolder(this.document.uri);
            const workspacePath = workspaceFolder
                ? workspaceFolder.uri.fsPath
                : path.dirname(this.document.uri.fsPath);

            const result = await this.daemonClient.importAsset({
                workspace_path: workspacePath,
                asset_name: assetName,
                asset_type: assetType,
                data_base64: dataBase64,
                source_path: sourcePath,
            });

            this.postMessage({
                type: "IMPORT_ASSET_RESULT",
                success: true,
                result,
            });
        } catch (error) {
            this.postMessage({
                type: "IMPORT_ASSET_RESULT",
                success: false,
                error: (error as Error).message,
            });
        }
    }

    private async resolveAndSendAssets(doc: RuxDocument | null): Promise<void> {
        if (!doc || this.isDisposed) return;
        try {
            const workspaceRoots = vscode.workspace.workspaceFolders
                ? vscode.workspace.workspaceFolders.map((wf) => wf.uri.fsPath)
                : [path.dirname(this.document.uri.fsPath)];
            const baseDir = path.dirname(this.document.uri.fsPath);

            const assetMap = await resolveAstAssets(doc, {
                baseDir,
                workspaceRoots,
                toWebviewUri: (fsPath) =>
                    this.webviewPanel.webview.asWebviewUri(vscode.Uri.file(fsPath)).toString(),
            });

            if (this.isDisposed) return;

            this.postMessage({
                type: "ASSET_MAP_UPDATE",
                assets: assetMap,
            });
        } catch (err) {
            console.error("Failed to resolve AST assets:", err);
        }
    }

    private async handleResolveAssetsRequest(paths: readonly string[]): Promise<void> {
        if (this.isDisposed || !paths || paths.length === 0) return;
        try {
            const workspaceRoots = vscode.workspace.workspaceFolders
                ? vscode.workspace.workspaceFolders.map((wf) => wf.uri.fsPath)
                : [path.dirname(this.document.uri.fsPath)];
            const baseDir = path.dirname(this.document.uri.fsPath);

            const assetMap: Record<string, ResolvedAssetItem> = {};
            await Promise.all(
                paths.map(async (p) => {
                    assetMap[p] = await resolveAssetPath(p, {
                        baseDir,
                        workspaceRoots,
                        toWebviewUri: (fsPath) =>
                            this.webviewPanel.webview.asWebviewUri(vscode.Uri.file(fsPath)).toString(),
                    });
                })
            );

            if (this.isDisposed) return;

            this.postMessage({
                type: "ASSET_MAP_UPDATE",
                assets: assetMap,
            });
        } catch (err) {
            console.error("Failed to resolve requested assets:", err);
        }
    }

    private postMessage(message: ExtensionToWebviewMessage): void {
        if (this.isDisposed) {
            return;
        }
        Promise.resolve(this.webviewPanel.webview.postMessage(message))
            .then((delivered) => {
                if (!delivered && !this.isDisposed) {
                    this.logIpc(`WARNING postMessage(${message.type}) returned false`);
                }
            })
            .catch((error: unknown) => {
                if (!this.isDisposed) {
                    const msg = error instanceof Error ? error.message : String(error);
                    this.logIpc(`ERROR postMessage(${message.type}) rejected: ${msg}`);
                }
            });
    }

    public dispose(): void {
        if (this.isDisposed) {
            return;
        }
        this.isDisposed = true;

        this.documentDebouncer.dispose();
        this.hotReloadService.dispose();
        this.aiGeneratorService.dispose();
        for (const timer of this.writeHashTimers) {
            clearTimeout(timer);
        }
        this.writeHashTimers.clear();
        this.supersedePendingDiffSessions();
        this.diffCoordinator.clear();
        if (this.validationDebounceTimer) {
            clearTimeout(this.validationDebounceTimer);
            this.validationDebounceTimer = null;
        }

        const docDir = path.dirname(this.document.uri.fsPath);
        void this.daemonClient.unwatchTarget({
            watch_dir: docDir,
        });

        this.diagnosticCollection.delete(this.document.uri);

        for (const disposable of this.disposables) {
            disposable.dispose();
        }
        this.disposables.length = 0;
    }
}
