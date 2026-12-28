import * as crypto from "crypto";
import * as path from "path";
import * as vscode from "vscode";
import type { DaemonClient } from "../daemon/DaemonClient";
import type { SyncServerManager } from "../daemon/SyncServerManager";
import { ActiveEditorTracker } from "./ActiveEditorTracker";
import type { DiffPreviewContentProvider } from "./DiffPreviewContentProvider";
import { RuxDocumentManager } from "./RuxDocumentManager";
import { buildWebviewCsp } from "./WebviewCsp";

export class RuxEditorProvider implements vscode.CustomTextEditorProvider {
    public static readonly viewType = "ruxel.ruxEditor";

    private readonly tracker = new ActiveEditorTracker<RuxDocumentManager>();

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly daemonClient: DaemonClient,
        private readonly diagnosticCollection: vscode.DiagnosticCollection,
        private readonly outputChannel?: vscode.OutputChannel,
        private readonly syncServerManager?: SyncServerManager,
        private readonly diffContentProvider?: DiffPreviewContentProvider
    ) {}

    private logIpc(message: string): void {
        if (this.outputChannel) {
            const timestamp = new Date().toISOString();
            this.outputChannel.appendLine(`[${timestamp}] [ipc] ${message}`);
        }
    }

    public async resolveCustomTextEditor(
        document: vscode.TextDocument,
        webviewPanel: vscode.WebviewPanel,
        _token: vscode.CancellationToken
    ): Promise<void> {
        try {
            const workspaceRoots = vscode.workspace.workspaceFolders
                ? vscode.workspace.workspaceFolders.map((wf) => wf.uri)
                : [];
            const docDirUri = vscode.Uri.file(path.dirname(document.uri.fsPath));

            webviewPanel.webview.options = {
                enableScripts: true,
                localResourceRoots: [
                    this.context.extensionUri,
                    vscode.Uri.joinPath(this.context.extensionUri, "webview-dist"),
                    vscode.Uri.joinPath(this.context.extensionUri, "dist"),
                    vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview"),
                    ...workspaceRoots,
                    docDirUri,
                ],
            };

            let previewPorts: number[] | undefined;
            void this.daemonClient.ensureStarted();
            await this.waitForDaemonConnection(1500, _token);
            if (this.daemonClient.status === "connected") {
                let probeTimer: NodeJS.Timeout | undefined;
                try {
                    const status = await Promise.race([
                        this.daemonClient.getWasmPreviewStatus(),
                        new Promise<null>((resolve) => {
                            probeTimer = setTimeout(() => resolve(null), 500);
                        }),
                    ]);
                    if (status && typeof status.port === "number" && status.port > 0) {
                        previewPorts = [status.port];
                    }
                } catch {
                    previewPorts = undefined;
                } finally {
                    if (probeTimer) {
                        clearTimeout(probeTimer);
                    }
                }
            }

            const allowedPreviewPorts = new Set<number>(previewPorts ?? []);

            const manager = new RuxDocumentManager(
                document,
                webviewPanel,
                this.daemonClient,
                this.diagnosticCollection,
                {
                    secrets: this.context.secrets,
                    outputChannel: this.outputChannel,
                    syncServerManager: this.syncServerManager,
                    diffContentProvider: this.diffContentProvider,
                    initialAllowedPreviewPorts: allowedPreviewPorts,
                    refreshWebviewHtmlForPorts: (ports) => {
                        webviewPanel.webview.html = this.getHtmlForWebview(
                            webviewPanel.webview,
                            ports
                        );
                    },
                }
            );

            const documentKey = document.uri.toString();
            this.tracker.register(documentKey, manager, webviewPanel.active);

            const viewStateDisposable = webviewPanel.onDidChangeViewState((event) => {
                this.tracker.setActiveState(manager, event.webviewPanel.active);
            });

            const disposeHandle = webviewPanel.onDidDispose(() => {
                viewStateDisposable.dispose();
                disposeHandle.dispose();
                this.tracker.unregister(documentKey, manager);
                manager.dispose();
            });

            webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview, previewPorts);
            this.logIpc(
                `Initialized custom editor for ${path.basename(document.uri.fsPath)} (daemonStatus=${this.daemonClient.status})`
            );
        } catch (error) {
            const msg = error instanceof Error ? error.stack || error.message : String(error);
            this.logIpc(`ERROR in resolveCustomTextEditor for ${path.basename(document.uri.fsPath)}: ${msg}`);
            throw error;
        }
    }

    private waitForDaemonConnection(
        timeoutMs: number,
        token?: vscode.CancellationToken
    ): Promise<void> {
        if (
            this.daemonClient.status === "connected" ||
            this.daemonClient.status === "error" ||
            token?.isCancellationRequested
        ) {
            return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
            let cancelSub: vscode.Disposable | undefined;
            const cleanup = () => {
                clearTimeout(timer);
                subscription.dispose();
                cancelSub?.dispose();
            };
            const timer = setTimeout(() => {
                cleanup();
                resolve();
            }, timeoutMs);
            const subscription = this.daemonClient.onDidChangeStatus((status) => {
                if (status === "connected" || status === "error") {
                    cleanup();
                    resolve();
                }
            });
            cancelSub = token?.onCancellationRequested(() => {
                cleanup();
                resolve();
            });
        });
    }

    public getActiveManager(): RuxDocumentManager | undefined {
        return this.tracker.getActive();
    }

    public getManagerForDocument(uri: vscode.Uri): RuxDocumentManager | undefined {
        return this.tracker.getByKey(uri.toString());
    }

    private getHtmlForWebview(
        webview: vscode.Webview,
        previewPorts?: readonly number[]
    ): string {
        const scriptUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, "webview-dist", "assets", "index.js")
        );
        const styleUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, "webview-dist", "assets", "index.css")
        );

        const cspSource = webview.cspSource;
        const nonce = getNonce();
        const syncServerUrl = vscode.workspace
            .getConfiguration("ruxel")
            .get<string>("collaboration.serverUrl", "ws://127.0.0.1:4040");
        const csp = buildWebviewCsp(cspSource, nonce, {
            syncServerUrl,
            localSyncServerUrl: this.syncServerManager?.getStatus().url,
            previewPorts,
        });

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <link rel="stylesheet" href="${styleUri}" />
    <title>Ruxel Studio</title>
</head>
<body class="bg-zinc-950 text-zinc-100 select-none overflow-hidden m-0 p-0 w-screen h-screen">
    <div id="root" class="w-full h-full flex flex-col"></div>
    <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }
}

function getNonce(): string {
    return crypto.randomBytes(16).toString("hex");
}
