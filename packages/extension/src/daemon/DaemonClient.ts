import * as child_process from "child_process";
import * as vscode from "vscode";
import {
    type AstParseErrorPayload,
    type AstPatchedFromCodePayload,
    type DaemonBuildAgentFeedbackPromptParams,
    type DaemonBuildAgentFeedbackPromptResult,
    type DaemonCodegenParams,
    type DaemonCodegenResult,
    type DaemonCompileWasmParams,
    type DaemonCompileWasmResult,
    type DaemonCrdtApplyDeltaParams,
    type DaemonCrdtApplyDeltaResult,
    type DaemonCrdtSyncParams,
    type DaemonCrdtSyncResult,
    type DaemonExportAgentWireframeParams,
    type DaemonExportAgentWireframeResult,
    type DaemonExportCodeParams,
    type DaemonExportCodeResult,
    type DaemonFormatParams,
    type DaemonFrameworkSyncStatusResult,
    type DaemonGenerateThemeParams,
    type DaemonImportAssetParams,
    type DaemonImportAssetResult,
    type DaemonImportFigmaParams,
    type DaemonImportFigmaResult,
    type DaemonImportFigmaTokensParams,
    type DaemonImportFigmaTokensResult,
    type DaemonPatchMultiFileParams,
    type DaemonPatchMultiFileResult,
    type DaemonPreviewExportDiffParams,
    type DaemonPreviewExportDiffResult,
    type DaemonRecordSyncHistoryParams,
    type DaemonRecordSyncHistoryResult,
    type DaemonReverseParseParams,
    type DaemonReverseParseResult,
    type DaemonStatus,
    type DaemonSyncHistoryKeyParams,
    type DaemonSyncHistoryOutcome,
    type DaemonUnwatchParams,
    type DaemonUnwatchResult,
    type DaemonValidateParams,
    type DaemonValidationResult,
    type DaemonVersionResult,
    type DaemonWasmBundleResult,
    type DaemonWasmPreviewStatus,
    type DaemonWatchParams,
    type DaemonWatchResult,
    type GeneratedFile,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { resolveBinary } from "./BinaryResolver";
import { JsonRpcConnection } from "./JsonRpcConnection";

function sanitizeRuxContent(content: string): string {
    try {
        const parsed = JSON.parse(content);
        if (parsed && typeof parsed === "object") {
            return serializeRuxDocument(parsed as Record<string, unknown>);
        }
    } catch {
        return content;
    }
    return content;
}

export class DaemonClient implements vscode.Disposable {
    private process: child_process.ChildProcess | null = null;
    private connection: JsonRpcConnection | null = null;
    private currentStatus: DaemonStatus = "disconnected";
    private readonly statusEmitter: vscode.EventEmitter<DaemonStatus> =
        new vscode.EventEmitter<DaemonStatus>();
    private readonly astPatchedEmitter: vscode.EventEmitter<AstPatchedFromCodePayload> =
        new vscode.EventEmitter<AstPatchedFromCodePayload>();
    private readonly astParseErrorEmitter: vscode.EventEmitter<AstParseErrorPayload> =
        new vscode.EventEmitter<AstParseErrorPayload>();
    private restartTimeout: NodeJS.Timeout | null = null;
    private startPromise: Promise<void> | null = null;
    private isExplicitlyDisposed: boolean = false;
    private readonly outputChannel: vscode.OutputChannel;
    private readonly ownsOutputChannel: boolean;
    private readonly processExitHandler = () => {
        this.killExistingProcess();
    };

    public readonly onDidChangeStatus: vscode.Event<DaemonStatus> =
        this.statusEmitter.event;
    public readonly onDidReceiveAstPatched: vscode.Event<AstPatchedFromCodePayload> =
        this.astPatchedEmitter.event;
    public readonly onDidReceiveAstParseError: vscode.Event<AstParseErrorPayload> =
        this.astParseErrorEmitter.event;

    constructor(
        private readonly extensionContext: vscode.ExtensionContext,
        outputChannel?: vscode.OutputChannel
    ) {
        if (outputChannel) {
            this.outputChannel = outputChannel;
            this.ownsOutputChannel = false;
        } else {
            this.outputChannel = vscode.window.createOutputChannel("Ruxel Studio");
            this.ownsOutputChannel = true;
        }
    }

    public get status(): DaemonStatus {
        return this.currentStatus;
    }

    public showLogs(): void {
        this.outputChannel.show(true);
    }

    private log(message: string): void {
        const timestamp = new Date().toISOString();
        this.outputChannel.appendLine(`[${timestamp}] [daemon] ${message}`);
    }

    private setStatus(status: DaemonStatus): void {
        if (this.currentStatus !== status) {
            this.currentStatus = status;
            this.statusEmitter.fire(status);
        }
    }

    private isConnectionReady(): boolean {
        return (
            this.connection !== null &&
            (this.currentStatus === "connected" ||
                this.currentStatus === "validating")
        );
    }

    public async ensureStarted(): Promise<void> {
        if (this.isExplicitlyDisposed) {
            return;
        }
        if (this.isConnectionReady()) {
            return;
        }
        if (this.startPromise) {
            return this.startPromise;
        }
        return this.start();
    }

    public async start(): Promise<void> {
        if (this.isExplicitlyDisposed) {
            return;
        }
        if (this.startPromise) {
            return this.startPromise;
        }

        const runStart = async () => {
            this.killExistingProcess();

            const isTrusted = vscode.workspace.isTrusted;
            const binaryPath = this.resolveDaemonBinaryPath();
            this.log(
                `Starting rux-daemon (trusted=${String(isTrusted)}, path=${binaryPath ?? "null"})`
            );

            if (!binaryPath) {
                this.setStatus("error");
                this.log("ERROR: Could not resolve rux-daemon executable binary.");
                return;
            }

            try {
                const spawned = child_process.spawn(binaryPath, ["--stdio"], {
                    stdio: ["pipe", "pipe", "pipe"],
                    windowsHide: true,
                });

                this.process = spawned;
                process.removeListener("exit", this.processExitHandler);
                process.once("exit", this.processExitHandler);
                this.connection = new JsonRpcConnection(spawned);

                spawned.stderr?.on("data", (chunk: Buffer | string) => {
                    const text = chunk.toString().trim();
                    if (text) {
                        this.log(`stderr: ${text}`);
                    }
                });

                this.connection.onNotification<AstPatchedFromCodePayload>(
                    "rux/astPatchedFromCode",
                    (payload) => {
                        this.astPatchedEmitter.fire(payload);
                    }
                );

                this.connection.onNotification<AstParseErrorPayload>(
                    "rux/astParseError",
                    (payload) => {
                        this.astParseErrorEmitter.fire(payload);
                    }
                );

                spawned.on("error", (error: Error) => {
                    if (this.process !== spawned) {
                        return;
                    }
                    this.log(`Process error: ${error.message}`);
                    this.setStatus("error");
                    this.scheduleRestart();
                });

                spawned.on("exit", (code: number | null, signal: string | null) => {
                    if (this.process !== spawned) {
                        return;
                    }
                    this.log(
                        `Process exited (code=${String(code)}, signal=${String(signal)})`
                    );
                    this.connection?.dispose();
                    this.connection = null;
                    this.process = null;
                    this.setStatus("disconnected");
                    this.scheduleRestart();
                });

                const versionInfo = await this.version();
                if (this.process !== spawned || this.isExplicitlyDisposed) {
                    return;
                }
                this.log(
                    `Connected (pid=${String(spawned.pid)}, version=${versionInfo.version}, protocol=${versionInfo.protocol_version})`
                );
                this.setStatus("connected");
            } catch (error) {
                const msg = error instanceof Error ? error.message : String(error);
                this.log(`ERROR during daemon initialization: ${msg}`);
                this.setStatus("error");
                this.scheduleRestart();
            }
        };

        this.startPromise = runStart().finally(() => {
            this.startPromise = null;
        });
        return this.startPromise;
    }

    private scheduleRestart(): void {
        if (this.isExplicitlyDisposed || this.restartTimeout) {
            return;
        }
        this.restartTimeout = setTimeout(() => {
            this.restartTimeout = null;
            if (!this.isExplicitlyDisposed) {
                void this.start();
            }
        }, 3000);
    }

    private killExistingProcess(): void {
        process.removeListener("exit", this.processExitHandler);
        if (this.restartTimeout) {
            clearTimeout(this.restartTimeout);
            this.restartTimeout = null;
        }

        if (this.connection) {
            this.connection.dispose();
            this.connection = null;
        }

        if (this.process) {
            const target = this.process;
            this.process = null;
            try {
                target.kill();
            } catch (err) {
                console.warn("Failed to kill daemon process:", err);
            }
            if (target.pid) {
                const pid = target.pid;
                const forceKillTimer = setTimeout(() => {
                    if (target.exitCode === null && target.signalCode === null) {
                        try {
                            process.kill(pid, "SIGKILL");
                        } catch {
                            return;
                        }
                    }
                }, 300);
                forceKillTimer.unref?.();
            }
        }
    }

    public resolveDaemonBinaryPath(): string | null {
        const isTrusted = vscode.workspace.isTrusted;
        const configPath = isTrusted
            ? vscode.workspace.getConfiguration("ruxel").get<string>("daemonPath")
            : undefined;
        const workspaceFolders = isTrusted
            ? vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath)
            : undefined;

        return resolveBinary("rux-daemon", {
            extensionPath: this.extensionContext.extensionPath,
            workspaceFolders,
            customConfigPath: configPath,
            isTrusted,
        });
    }

    public resolveSyncServerBinaryPath(): string | null {
        const isTrusted = vscode.workspace.isTrusted;
        const configPath = isTrusted
            ? vscode.workspace.getConfiguration("ruxel").get<string>("syncServerPath")
            : undefined;
        const workspaceFolders = isTrusted
            ? vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath)
            : undefined;

        return resolveBinary("rux-sync-server", {
            extensionPath: this.extensionContext.extensionPath,
            workspaceFolders,
            customConfigPath: configPath,
            isTrusted,
        });
    }

    public async validate(content: string): Promise<DaemonValidationResult> {
        if (!this.connection || !this.isConnectionReady()) {
            return {
                valid: false,
                errors: [
                    {
                        message: "rux-daemon is not connected",
                        code: "DAEMON_UNAVAILABLE",
                    },
                ],
            };
        }

        this.setStatus("validating");
        try {
            const params: DaemonValidateParams = {
                content: sanitizeRuxContent(content),
            };
            const result = await this.connection.sendRequest<
                DaemonValidationResult,
                DaemonValidateParams
            >("rux/validate", params);
            if (this.connection && this.process) {
                this.setStatus("connected");
            }
            return result;
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            this.log(`validate RPC failed: ${msg}`);
            if (this.connection && this.process) {
                this.setStatus("connected");
            } else {
                this.setStatus("error");
            }
            return {
                valid: false,
                errors: [
                    {
                        message: msg,
                        code: "RPC_ERROR",
                    },
                ],
            };
        }
    }

    public async format(content: string): Promise<string> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const params: DaemonFormatParams = {
            content: sanitizeRuxContent(content),
        };
        const result = await this.connection.sendRequest<
            { formatted: string },
            DaemonFormatParams
        >("rux/format", params);
        return result.formatted;
    }

    public async generateCode(
        params: DaemonCodegenParams
    ): Promise<DaemonCodegenResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonCodegenParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            DaemonCodegenResult,
            DaemonCodegenParams
        >("rux/codegen", sanitizedParams);
    }

    public async exportCode(
        params: DaemonExportCodeParams
    ): Promise<DaemonExportCodeResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonExportCodeParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            DaemonExportCodeResult,
            DaemonExportCodeParams
        >("rux/exportCode", sanitizedParams);
    }

    public async exportAgentWireframe(
        params: DaemonExportAgentWireframeParams
    ): Promise<DaemonExportAgentWireframeResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonExportAgentWireframeParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            DaemonExportAgentWireframeResult,
            DaemonExportAgentWireframeParams
        >("rux/exportAgentWireframe", sanitizedParams);
    }

    public async buildAgentFeedbackPrompt(
        params: DaemonBuildAgentFeedbackPromptParams
    ): Promise<DaemonBuildAgentFeedbackPromptResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonBuildAgentFeedbackPromptParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            DaemonBuildAgentFeedbackPromptResult,
            DaemonBuildAgentFeedbackPromptParams
        >("rux/buildAgentFeedbackPrompt", sanitizedParams);
    }

    public async previewExportDiff(
        params: DaemonPreviewExportDiffParams
    ): Promise<DaemonPreviewExportDiffResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonPreviewExportDiffParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            DaemonPreviewExportDiffResult,
            DaemonPreviewExportDiffParams
        >("rux/previewExportDiff", sanitizedParams);
    }

    public async generateTheme(
        params: DaemonGenerateThemeParams
    ): Promise<GeneratedFile> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonGenerateThemeParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            GeneratedFile,
            DaemonGenerateThemeParams
        >("rux/generateTheme", sanitizedParams);
    }

    public async watchTarget(
        params: DaemonWatchParams
    ): Promise<DaemonWatchResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonWatchResult,
            DaemonWatchParams
        >("rux/watchTarget", params);
    }

    public async unwatchTarget(
        params: DaemonUnwatchParams
    ): Promise<DaemonUnwatchResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonUnwatchResult,
            DaemonUnwatchParams
        >("rux/unwatchTarget", params);
    }

    public async reverseParse(
        params: DaemonReverseParseParams
    ): Promise<DaemonReverseParseResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonReverseParseResult,
            DaemonReverseParseParams
        >("rux/reverseParse", params);
    }

    public async importFigma(
        params: DaemonImportFigmaParams
    ): Promise<DaemonImportFigmaResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonImportFigmaResult,
            DaemonImportFigmaParams
        >("rux/importFigma", params);
    }

    public async compileWasm(
        params: DaemonCompileWasmParams
    ): Promise<DaemonCompileWasmResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonCompileWasmParams = {
            ...params,
            content: sanitizeRuxContent(params.content),
        };
        return this.connection.sendRequest<
            DaemonCompileWasmResult,
            DaemonCompileWasmParams
        >("rux/compileWasm", sanitizedParams);
    }

    public async getWasmPreviewStatus(): Promise<DaemonWasmPreviewStatus> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<DaemonWasmPreviewStatus>(
            "rux/getWasmPreviewStatus"
        );
    }

    public async getWasmBundle(): Promise<DaemonWasmBundleResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<DaemonWasmBundleResult>(
            "rux/getWasmBundle"
        );
    }

    public async importAsset(
        params: DaemonImportAssetParams
    ): Promise<DaemonImportAssetResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonImportAssetResult,
            DaemonImportAssetParams
        >("rux/importAsset", params);
    }

    public async getFrameworkSyncStatus(): Promise<DaemonFrameworkSyncStatusResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<DaemonFrameworkSyncStatusResult>(
            "rux/getFrameworkSyncStatus"
        );
    }

    public async patchMultiFile(
        params: DaemonPatchMultiFileParams
    ): Promise<DaemonPatchMultiFileResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonPatchMultiFileResult,
            DaemonPatchMultiFileParams
        >("rux/patchMultiFile", params);
    }

    public async crdtSync(
        params: DaemonCrdtSyncParams
    ): Promise<DaemonCrdtSyncResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonCrdtSyncResult,
            DaemonCrdtSyncParams
        >("rux/crdtSync", params);
    }

    public async crdtApplyDelta(
        params: DaemonCrdtApplyDeltaParams
    ): Promise<DaemonCrdtApplyDeltaResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        return this.connection.sendRequest<
            DaemonCrdtApplyDeltaResult,
            DaemonCrdtApplyDeltaParams
        >("rux/crdtApplyDelta", params);
    }

    public async importFigmaTokens(
        params: DaemonImportFigmaTokensParams
    ): Promise<DaemonImportFigmaTokensResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }

        const sanitizedParams: DaemonImportFigmaTokensParams = {
            ...params,
            ...(params.content ? { content: sanitizeRuxContent(params.content) } : {}),
        };
        return this.connection.sendRequest<
            DaemonImportFigmaTokensResult,
            DaemonImportFigmaTokensParams
        >("rux/importFigmaTokens", sanitizedParams);
    }

    public async recordSyncHistory(
        params: DaemonRecordSyncHistoryParams
    ): Promise<DaemonRecordSyncHistoryResult> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }
        return this.connection.sendRequest<
            DaemonRecordSyncHistoryResult,
            DaemonRecordSyncHistoryParams
        >("rux/recordSyncHistory", params);
    }

    public async undoSync(docKey: string): Promise<DaemonSyncHistoryOutcome> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }
        return this.connection.sendRequest<
            DaemonSyncHistoryOutcome,
            DaemonSyncHistoryKeyParams
        >("rux/undoSync", { doc_key: docKey });
    }

    public async redoSync(docKey: string): Promise<DaemonSyncHistoryOutcome> {
        if (!this.connection || !this.isConnectionReady()) {
            throw new Error("rux-daemon is not connected");
        }
        return this.connection.sendRequest<
            DaemonSyncHistoryOutcome,
            DaemonSyncHistoryKeyParams
        >("rux/redoSync", { doc_key: docKey });
    }

    public async version(): Promise<DaemonVersionResult> {
        if (!this.connection) {
            throw new Error("rux-daemon is not running");
        }

        return this.connection.sendRequest<DaemonVersionResult>("rux/version");
    }

    public async setTelemetryOptIn(enabled: boolean): Promise<boolean> {
        if (!this.connection || !this.isConnectionReady()) {
            return false;
        }
        const result = await this.connection.sendRequest<
            { success: boolean; enabled: boolean },
            { enabled: boolean }
        >("rux/setTelemetryOptIn", { enabled });
        return result.enabled;
    }

    public async getTelemetryStatus(): Promise<{
        enabled: boolean;
        client_id: string;
        session_id: string;
        log_path: string;
        reports_recorded: number;
    } | null> {
        if (!this.connection || !this.isConnectionReady()) {
            return null;
        }
        return this.connection.sendRequest("rux/telemetryStatus");
    }

    public async restart(): Promise<void> {
        this.log("Manual daemon restart requested.");
        this.startPromise = null;
        this.killExistingProcess();
        await this.start();
    }

    public dispose(): void {
        this.isExplicitlyDisposed = true;
        this.killExistingProcess();
        this.setStatus("disconnected");
        this.statusEmitter.dispose();
        this.astPatchedEmitter.dispose();
        this.astParseErrorEmitter.dispose();
        if (this.ownsOutputChannel) {
            this.outputChannel.dispose();
        }
    }
}
