import * as path from "path";
import * as vscode from "vscode";
import { DOCS_URLS } from "@ruxel/shared-types";
import { DaemonClient } from "./daemon/DaemonClient";
import { SyncServerManager } from "./daemon/SyncServerManager";
import {
    DIFF_PREVIEW_SCHEME,
    DiffPreviewContentProvider,
} from "./editor/DiffPreviewContentProvider";
import { RuxEditorProvider } from "./editor/RuxEditorProvider";

let activeSyncServerManager: SyncServerManager | null = null;
let activeDaemonClient: DaemonClient | null = null;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const diagnosticCollection =
        vscode.languages.createDiagnosticCollection("ruxel");
    context.subscriptions.push(diagnosticCollection);

    const outputChannel = vscode.window.createOutputChannel("Ruxel Studio");
    context.subscriptions.push(outputChannel);

    const daemonClient = new DaemonClient(context, outputChannel);
    activeDaemonClient = daemonClient;
    context.subscriptions.push(daemonClient);

    const syncServerManager = new SyncServerManager({
        extensionPath: context.extensionPath,
        getIsTrusted: () => vscode.workspace.isTrusted,
        getCustomBinaryPath: () =>
            vscode.workspace.getConfiguration("ruxel").get<string>("syncServerPath") ?? undefined,
        getWorkspaceFolders: () =>
            vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath),
        getDbPath: () =>
            path.join(context.globalStorageUri.fsPath, "rux_cloud_presets.db"),
        log: (message) => {
            const timestamp = new Date().toISOString();
            outputChannel.appendLine(`[${timestamp}] [sync-server] ${message}`);
        },
    });
    activeSyncServerManager = syncServerManager;
    context.subscriptions.push(syncServerManager);

    void daemonClient.start();

    const diffContentProvider = new DiffPreviewContentProvider();
    context.subscriptions.push(
        diffContentProvider,
        vscode.workspace.registerTextDocumentContentProvider(
            DIFF_PREVIEW_SCHEME,
            diffContentProvider
        )
    );

    const editorProvider = new RuxEditorProvider(
        context,
        daemonClient,
        diagnosticCollection,
        outputChannel,
        syncServerManager,
        diffContentProvider
    );

    context.subscriptions.push(
        vscode.window.registerCustomEditorProvider(
            RuxEditorProvider.viewType,
            editorProvider,
            {
                webviewOptions: {
                    retainContextWhenHidden: true,
                },
                supportsMultipleEditorsPerDocument: false,
            }
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("ruxel.restartDaemon", async () => {
            await daemonClient.restart();
            void vscode.window.showInformationMessage(
                "Ruxel AST daemon restarted successfully."
            );
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand(
            "ruxel.validateCurrentDocument",
            async () => {
                const activeManager = editorProvider.getActiveManager();
                if (activeManager) {
                    await activeManager.runValidation(activeManager.getDocumentText());
                    return;
                }

                const activeEditor = vscode.window.activeTextEditor;
                if (!activeEditor || !activeEditor.document.fileName.endsWith(".rux")) {
                    void vscode.window.showWarningMessage(
                        "No active .rux document to validate."
                    );
                    return;
                }

                const manager = editorProvider.getManagerForDocument(
                    activeEditor.document.uri
                );
                if (manager) {
                    await manager.runValidation(activeEditor.document.getText());
                } else {
                    const result = await daemonClient.validate(
                        activeEditor.document.getText()
                    );
                    if (result.valid) {
                        void vscode.window.showInformationMessage(
                            "Document is valid!"
                        );
                    } else {
                        void vscode.window.showErrorMessage(
                            `Validation failed with ${result.errors.length} errors.`
                        );
                    }
                }
            }
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand(
            "ruxel.formatCurrentDocument",
            async () => {
                const activeManager = editorProvider.getActiveManager();
                if (activeManager) {
                    await activeManager.formatDocument();
                    return;
                }

                const activeEditor = vscode.window.activeTextEditor;
                if (!activeEditor || !activeEditor.document.fileName.endsWith(".rux")) {
                    return;
                }

                const manager = editorProvider.getManagerForDocument(
                    activeEditor.document.uri
                );
                if (manager) {
                    await manager.formatDocument();
                } else {
                    try {
                        const formatted = await daemonClient.format(
                            activeEditor.document.getText()
                        );
                        const entireRange = new vscode.Range(
                            activeEditor.document.positionAt(0),
                            activeEditor.document.positionAt(
                                activeEditor.document.getText().length
                            )
                        );
                        await activeEditor.edit((editBuilder) => {
                            editBuilder.replace(entireRange, formatted);
                        });
                    } catch (error) {
                        const message =
                            error instanceof Error ? error.message : String(error);
                        void vscode.window.showErrorMessage(
                            `Formatting failed: ${message}`
                        );
                    }
                }
            }
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("ruxel.generateCode", async () => {
            const activeManager = editorProvider.getActiveManager();
            if (activeManager) {
                await activeManager.exportCodeToDisk();
                return;
            }

            const activeEditor = vscode.window.activeTextEditor;
            if (!activeEditor || !activeEditor.document.fileName.endsWith(".rux")) {
                void vscode.window.showWarningMessage(
                    "No active .rux document to generate code from."
                );
                return;
            }

            const manager = editorProvider.getManagerForDocument(
                activeEditor.document.uri
            );
            if (manager) {
                await manager.exportCodeToDisk();
            } else {
                try {
                    const docDir = path.dirname(activeEditor.document.uri.fsPath);
                    await daemonClient.exportCode({
                        content: activeEditor.document.getText(),
                        output_dir: docDir,
                        rux_path: activeEditor.document.uri.fsPath,
                    });
                    void vscode.window.showInformationMessage(
                        `Ruxel: Generated ui_generated.rs and controller.rs in ${docDir}`
                    );
                } catch (error) {
                    const message =
                        error instanceof Error ? error.message : String(error);
                    void vscode.window.showErrorMessage(
                        `Code generation failed: ${message}`
                    );
                }
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("ruxel.toggleTelemetry", async () => {
            const config = vscode.workspace.getConfiguration("ruxel");
            const current = config.get<boolean>("telemetry.enabled", false);
            const updated = !current;
            await config.update(
                "telemetry.enabled",
                updated,
                vscode.ConfigurationTarget.Global
            );
            await daemonClient.setTelemetryOptIn(updated);
            void vscode.window.showInformationMessage(
                `Ruxel anonymous crash telemetry is now ${updated ? "ENABLED" : "DISABLED"}.`
            );
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("ruxel.setAiApiKey", async () => {
            const config = vscode.workspace.getConfiguration("ruxel");
            const configuredProvider = config.get<string>("ai.provider", "local");
            const providerChoices = ["openai", "anthropic", "gemini", "local"].sort((a, b) =>
                a === configuredProvider ? -1 : b === configuredProvider ? 1 : 0
            );
            const provider = await vscode.window.showQuickPick(providerChoices, {
                placeHolder: "Select AI provider to configure API key in VS Code SecretStorage",
                ignoreFocusOut: true,
            });
            if (!provider) {
                return;
            }
            const secretKeyName = `ruxel.ai.apiKey.${provider}`;
            const entered = await vscode.window.showInputBox({
                prompt: `Enter API key for ${provider} (leave empty to remove stored key)`,
                password: true,
                ignoreFocusOut: true,
            });
            if (entered === undefined) {
                return;
            }
            const trimmed = entered.trim();
            if (!trimmed) {
                await context.secrets.delete(secretKeyName);
                void vscode.window.showInformationMessage(
                    `Ruxel Studio: Cleared stored API key for ${provider}.`
                );
                return;
            }
            await context.secrets.store(secretKeyName, trimmed);
            void vscode.window.showInformationMessage(
                `Ruxel Studio: Saved API key for ${provider} securely in VS Code SecretStorage.`
            );
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("ruxel.exportAgentWireframe", async () => {
            const activeManager = editorProvider.getActiveManager();
            if (activeManager) {
                await activeManager.exportAgentWireframe(
                    activeManager.getDocumentText(),
                    "file",
                    true
                );
                return;
            }
            const activeEditor = vscode.window.activeTextEditor;
            if (!activeEditor || !activeEditor.document.fileName.endsWith(".rux")) {
                void vscode.window.showWarningMessage(
                    "No active .rux document to export wireframe from."
                );
                return;
            }
            try {
                const res = await daemonClient.exportAgentWireframe({
                    content: activeEditor.document.getText(),
                });
                await vscode.env.clipboard.writeText(res.json);
                void vscode.window.showInformationMessage(
                    "Ruxel Studio: Copied agent-readable wireframe JSON to clipboard."
                );
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                void vscode.window.showErrorMessage(
                    `Ruxel Studio: Failed to export agent wireframe: ${message}`
                );
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand("ruxel.openDocumentation", async () => {
            await vscode.env.openExternal(vscode.Uri.parse(DOCS_URLS.home));
        })
    );

    await initializeTelemetry(context, daemonClient);
}

async function initializeTelemetry(
    context: vscode.ExtensionContext,
    daemonClient: DaemonClient
): Promise<void> {
    const TELEMETRY_PROMPTED_KEY = "ruxel.telemetryPrompted";
    const config = vscode.workspace.getConfiguration("ruxel");

    const hasPrompted = context.globalState.get<boolean>(TELEMETRY_PROMPTED_KEY, false);

    const syncWithDaemon = async (enabled: boolean) => {
        try {
            await daemonClient.setTelemetryOptIn(enabled);
        } catch {
            return;
        }
    };

    if (!hasPrompted) {
        void (async () => {
            const choice = await vscode.window.showInformationMessage(
                "Help improve Ruxel Studio by sharing anonymous parsing crash reports.",
                "Yes, Opt In",
                "No Thanks"
            );
            const optIn = choice === "Yes, Opt In";
            await context.globalState.update(TELEMETRY_PROMPTED_KEY, true);
            await config.update(
                "telemetry.enabled",
                optIn,
                vscode.ConfigurationTarget.Global
            );
            await syncWithDaemon(optIn);
        })();
    } else {
        const isEnabled = config.get<boolean>("telemetry.enabled", false);
        void syncWithDaemon(isEnabled);
    }

    context.subscriptions.push(
        daemonClient.onDidChangeStatus((status) => {
            if (status === "connected") {
                const isEnabled = vscode.workspace
                    .getConfiguration("ruxel")
                    .get<boolean>("telemetry.enabled", false);
                void syncWithDaemon(isEnabled);
            }
        })
    );

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(async (event) => {
            if (event.affectsConfiguration("ruxel.telemetry.enabled")) {
                const isEnabled = vscode.workspace
                    .getConfiguration("ruxel")
                    .get<boolean>("telemetry.enabled", false);
                await syncWithDaemon(isEnabled);
            }
        })
    );
}

export function deactivate(): void {
    activeSyncServerManager?.dispose();
    activeSyncServerManager = null;
    activeDaemonClient?.dispose();
    activeDaemonClient = null;
}
