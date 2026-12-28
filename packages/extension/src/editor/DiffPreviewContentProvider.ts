import * as vscode from "vscode";

export const DIFF_PREVIEW_SCHEME = "ruxel-preview";

export class DiffPreviewContentProvider implements vscode.TextDocumentContentProvider {
    private readonly contents = new Map<string, string>();
    private readonly onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();

    public readonly onDidChange: vscode.Event<vscode.Uri> = this.onDidChangeEmitter.event;

    public provideTextDocumentContent(uri: vscode.Uri): string {
        return this.contents.get(uri.toString()) ?? "";
    }

    public setContent(uri: vscode.Uri, content: string): void {
        this.contents.set(uri.toString(), content);
        this.onDidChangeEmitter.fire(uri);
    }

    public deleteContent(uri: vscode.Uri): void {
        this.contents.delete(uri.toString());
    }

    public clear(): void {
        const uris = Array.from(this.contents.keys());
        this.contents.clear();
        for (const raw of uris) {
            this.onDidChangeEmitter.fire(vscode.Uri.parse(raw));
        }
    }

    public dispose(): void {
        this.contents.clear();
        this.onDidChangeEmitter.dispose();
    }
}

export function buildPreviewUri(previewId: string, relativePath: string, side: "original" | "proposed"): vscode.Uri {
    const cleanRel = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    return vscode.Uri.parse(`${DIFF_PREVIEW_SCHEME}://${side}/${previewId}/${cleanRel}`);
}
