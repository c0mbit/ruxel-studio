import type { BindingCompletionItem } from "@ruxel/shared-types";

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

export function filterAndDeduplicateCompletions(
    items: readonly BindingCompletionItem[],
    prefix: string,
    limit: number = 50
): BindingCompletionItem[] {
    const normalizedPrefix = prefix.trim().toLowerCase();
    const seen = new Set<string>();
    const results: BindingCompletionItem[] = [];

    for (const item of items) {
        const key = item.insertText;
        if (seen.has(key)) {
            continue;
        }
        if (normalizedPrefix.length > 0) {
            const matchesInsert = item.insertText.toLowerCase().includes(normalizedPrefix);
            const matchesLabel = item.label.toLowerCase().includes(normalizedPrefix);
            const barePrefix = normalizedPrefix.replace(/^(app_state|state|self)\./, "");
            const matchesBare =
                barePrefix.length > 0 &&
                (item.label.toLowerCase().includes(barePrefix) ||
                    item.insertText.toLowerCase().includes(barePrefix));
            if (!matchesInsert && !matchesLabel && !matchesBare) {
                continue;
            }
        }
        seen.add(key);
        results.push(item);
        if (results.length >= limit) {
            break;
        }
    }

    return results.sort((a, b) => a.insertText.localeCompare(b.insertText));
}

export function extractRustBindingsFromSource(
    source: string,
    prefix: string
): BindingCompletionItem[] {
    if (!source) {
        return [];
    }

    const nsPrefix = resolveNamespacePrefix(prefix);
    const lines = source.split(/\r?\n/);
    const collected: BindingCompletionItem[] = [];

    let currentContext: "none" | "struct" | "impl" = "none";
    let currentOwner = "";
    let braceDepth = 0;

    const structHeaderRegex = /^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_][A-Za-z0-9_]*)\b/;
    const implHeaderRegex = /^\s*impl(?:<[^>]*>)?\s+(?:[A-Za-z0-9_:]+\s+for\s+)?([A-Za-z_][A-Za-z0-9_]*)\b/;
    const fieldRegex = /^\s*(?:pub(?:\([^)]*\))?\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*([^,{=]+?)(?:,|\s*$)/;
    const methodRegex = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)(?:\s*->\s*([^\{]+))?/;

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#[")) {
            continue;
        }

        const openCount = (line.match(/\{/g) ?? []).length;
        const closeCount = (line.match(/\}/g) ?? []).length;

        if (currentContext === "none") {
            const structMatch = structHeaderRegex.exec(line);
            if (structMatch && line.includes("{")) {
                currentContext = "struct";
                currentOwner = structMatch[1];
                braceDepth = openCount - closeCount;
                if (braceDepth <= 0) {
                    currentContext = "none";
                    currentOwner = "";
                    braceDepth = 0;
                }
                continue;
            }

            const implMatch = implHeaderRegex.exec(line);
            if (implMatch && line.includes("{")) {
                currentContext = "impl";
                currentOwner = implMatch[1];
                braceDepth = openCount - closeCount;
                if (braceDepth <= 0) {
                    currentContext = "none";
                    currentOwner = "";
                    braceDepth = 0;
                }
                continue;
            }
            continue;
        }

        if (braceDepth === 1 && currentContext === "struct") {
            const fieldMatch = fieldRegex.exec(line);
            if (fieldMatch && !line.startsWith("fn ")) {
                const fieldName = fieldMatch[1];
                const fieldType = fieldMatch[2].trim();
                collected.push({
                    label: fieldName,
                    insertText: `${nsPrefix}${fieldName}`,
                    detail: `${currentOwner}.${fieldName}: ${fieldType}`,
                    kind: "field",
                    source: "fallback",
                });
            }
        } else if (braceDepth === 1 && currentContext === "impl") {
            const methodMatch = methodRegex.exec(line);
            if (methodMatch) {
                const fnName = methodMatch[1];
                const params = methodMatch[2].trim();
                const retType = methodMatch[3]?.trim();
                if (params.includes("self")) {
                    collected.push({
                        label: `${fnName}()`,
                        insertText: `${nsPrefix}${fnName}()`,
                        detail: retType
                            ? `${currentOwner}::${fnName} -> ${retType}`
                            : `${currentOwner}::${fnName}`,
                        kind: "method",
                        source: "fallback",
                    });
                }
            }
        }

        braceDepth += openCount - closeCount;
        if (braceDepth <= 0) {
            currentContext = "none";
            currentOwner = "";
            braceDepth = 0;
        }
    }

    return filterAndDeduplicateCompletions(collected, prefix);
}
