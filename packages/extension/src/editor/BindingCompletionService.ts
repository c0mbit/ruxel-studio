import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import type { BindingCompletionItem } from "@ruxel/shared-types";
import {
    extractRustBindingsFromSource,
    filterAndDeduplicateCompletions,
} from "./BindingCompletionParser";

function resolveNamespacePrefix(prefix: string): string {
    const trimmed = prefix.trim();
    if (trimmed.startsWith("self.")) {
        return "self.";
    }
    if (trimmed.startsWith("state.")) {
        return "state.";
    }
    return "app_state.";
}

function mapSymbolKind(
    kind: vscode.SymbolKind
): BindingCompletionItem["kind"] | null {
    switch (kind) {
        case vscode.SymbolKind.Field:
        case vscode.SymbolKind.Property:
            return "field";
        case vscode.SymbolKind.Method:
        case vscode.SymbolKind.Function:
            return "method";
        case vscode.SymbolKind.Struct:
        case vscode.SymbolKind.Class:
            return "struct";
        case vscode.SymbolKind.Variable:
        case vscode.SymbolKind.Constant:
            return "variable";
        default:
            return null;
    }
}

function collectFromDocumentSymbols(
    symbols: readonly vscode.DocumentSymbol[],
    nsPrefix: string,
    ownerName: string,
    out: BindingCompletionItem[]
): void {
    for (const sym of symbols) {
        const mappedKind = mapSymbolKind(sym.kind);
        if (mappedKind === "field" || mappedKind === "variable") {
            out.push({
                label: sym.name,
                insertText: `${nsPrefix}${sym.name}`,
                detail: ownerName
                    ? `${ownerName}.${sym.name}${sym.detail ? `: ${sym.detail}` : ""}`
                    : sym.detail || undefined,
                kind: mappedKind,
                source: "lsp",
            });
        } else if (mappedKind === "method" && ownerName) {
            out.push({
                label: `${sym.name}()`,
                insertText: `${nsPrefix}${sym.name}()`,
                detail: `${ownerName}::${sym.name}${sym.detail ? ` ${sym.detail}` : ""}`,
                kind: "method",
                source: "lsp",
            });
        }

        if (sym.children && sym.children.length > 0) {
            const nextOwner =
                sym.kind === vscode.SymbolKind.Struct ||
                sym.kind === vscode.SymbolKind.Class ||
                sym.kind === vscode.SymbolKind.Object
                    ? sym.name
                    : ownerName;
            collectFromDocumentSymbols(sym.children, nsPrefix, nextOwner, out);
        }
    }
}

async function collectCandidateRustUris(
    docUri: vscode.Uri
): Promise<vscode.Uri[]> {
    const docDir = path.dirname(docUri.fsPath);
    const prioritizedPaths = [
        path.join(docDir, "controller.rs"),
        path.join(docDir, "ui_generated.rs"),
        path.join(docDir, "src", "main.rs"),
        path.join(docDir, "src", "state.rs"),
        path.join(docDir, "src", "app.rs"),
        path.join(docDir, "src", "controller.rs"),
    ];

    const seen = new Set<string>();
    const uris: vscode.Uri[] = [];

    for (const filePath of prioritizedPaths) {
        if (fs.existsSync(filePath)) {
            const uri = vscode.Uri.file(filePath);
            if (!seen.has(uri.fsPath)) {
                seen.add(uri.fsPath);
                uris.push(uri);
            }
        }
    }

    try {
        const wsFiles = await vscode.workspace.findFiles(
            "**/*.rs",
            "**/target/**",
            15
        );
        for (const uri of wsFiles) {
            if (!seen.has(uri.fsPath)) {
                seen.add(uri.fsPath);
                uris.push(uri);
            }
        }
    } catch {
        return uris;
    }

    return uris;
}

export async function resolveWorkspaceBindingCompletions(
    docUri: vscode.Uri,
    prefix: string
): Promise<{
    items: BindingCompletionItem[];
    source: "lsp" | "fallback" | "mixed";
}> {
    const nsPrefix = resolveNamespacePrefix(prefix);
    const candidateUris = await collectCandidateRustUris(docUri);

    const lspItems: BindingCompletionItem[] = [];
    for (const uri of candidateUris) {
        try {
            const symbols = await vscode.commands.executeCommand<
                vscode.DocumentSymbol[] | undefined
            >("vscode.executeDocumentSymbolProvider", uri);
            if (Array.isArray(symbols) && symbols.length > 0) {
                collectFromDocumentSymbols(symbols, nsPrefix, "", lspItems);
            }
        } catch {
            continue;
        }
    }

    const bareQuery = prefix.trim().replace(/^(app_state|state|self)\./, "");
    try {
        const wsSymbols = await vscode.commands.executeCommand<
            vscode.SymbolInformation[] | undefined
        >("vscode.executeWorkspaceSymbolProvider", bareQuery);
        if (Array.isArray(wsSymbols)) {
            for (const sym of wsSymbols) {
                if (!sym.location.uri.fsPath.endsWith(".rs")) {
                    continue;
                }
                const mappedKind = mapSymbolKind(sym.kind);
                if (mappedKind === "field" || mappedKind === "method") {
                    const cleanName = sym.name.replace(/\(\)$/, "");
                    lspItems.push({
                        label: mappedKind === "method" ? `${cleanName}()` : cleanName,
                        insertText:
                            mappedKind === "method"
                                ? `${nsPrefix}${cleanName}()`
                                : `${nsPrefix}${cleanName}`,
                        detail: sym.containerName
                            ? `${sym.containerName}.${cleanName}`
                            : undefined,
                        kind: mappedKind,
                        source: "lsp",
                    });
                }
            }
        }
    } catch {
        void 0;
    }

    const fallbackItems: BindingCompletionItem[] = [];
    if (lspItems.length === 0) {
        for (const uri of candidateUris) {
            try {
                const content = await fs.promises.readFile(uri.fsPath, "utf-8");
                fallbackItems.push(...extractRustBindingsFromSource(content, prefix));
            } catch {
                continue;
            }
        }
    }

    const merged = filterAndDeduplicateCompletions(
        [...lspItems, ...fallbackItems],
        prefix,
        50
    );

    const hasLsp = merged.some((item) => item.source === "lsp");
    const hasFallback = merged.some((item) => item.source === "fallback");
    const source: "lsp" | "fallback" | "mixed" =
        hasLsp && hasFallback ? "mixed" : hasLsp ? "lsp" : "fallback";

    return {
        items: merged,
        source,
    };
}
