import type { EventHandler, RuxDocument, WidgetNode } from "@ruxel/shared-types";

export interface CodeLocation {
    readonly line: number;
    readonly character: number;
}

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findNodeRecursive(node: WidgetNode, nodeId: string): WidgetNode | null {
    if (node.id === nodeId) {
        return node;
    }
    if (node.children) {
        for (const child of node.children) {
            const found = findNodeRecursive(child, nodeId);
            if (found) {
                return found;
            }
        }
    }
    return null;
}

export function extractNodeHandlerNames(
    doc: RuxDocument | null,
    nodeId: string
): string[] {
    if (!doc) {
        return [];
    }
    const target = findNodeRecursive(doc.root, nodeId);
    if (!target || !target.events) {
        return [];
    }

    const handlers = new Set<string>();
    const standardEvents: (EventHandler | undefined)[] = [
        target.events.on_click,
        target.events.on_change,
        target.events.on_hover,
        target.events.on_submit,
        target.events.on_focus,
    ];
    for (const ev of standardEvents) {
        if (ev?.handler_name) {
            handlers.add(ev.handler_name);
        }
    }
    if (target.events.custom_events) {
        for (const ev of Object.values(target.events.custom_events)) {
            if (ev?.handler_name) {
                handlers.add(ev.handler_name);
            }
        }
    }
    return Array.from(handlers);
}

export function findNodeLineInRuxText(
    ruxText: string,
    nodeId: string
): CodeLocation | null {
    if (!ruxText || !nodeId) {
        return null;
    }
    const escaped = escapeRegex(nodeId);
    const exactIdLineRegex = new RegExp(`^\\s*"id"\\s*:\\s*"${escaped}"`);
    const inlineIdRegex = new RegExp(`"id"\\s*:\\s*"${escaped}"`);
    const lines = ruxText.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
        const match = exactIdLineRegex.exec(lines[i]);
        if (match) {
            const charIdx = lines[i].indexOf(`"${nodeId}"`);
            return {
                line: i,
                character: charIdx >= 0 ? charIdx : 0,
            };
        }
    }

    for (let i = 0; i < lines.length; i++) {
        const match = inlineIdRegex.exec(lines[i]);
        if (match) {
            return {
                line: i,
                character: match.index,
            };
        }
    }

    return null;
}

export function findNodeLineInRustCode(
    rustText: string,
    nodeId: string,
    handlerNames: readonly string[] = []
): CodeLocation | null {
    if (!rustText || !nodeId) {
        return null;
    }
    const escaped = escapeRegex(nodeId);
    const upperConst = escapeRegex(nodeId.toUpperCase());

    const patterns: RegExp[] = [
        new RegExp(`\\bpub\\s+const\\s+${upperConst}\\b`),
        new RegExp(`\\bid\\s*:\\s*"${escaped}"`),
        new RegExp(`rux-widget\\s*:\\s*${escaped}\\b|rux_id\\(\\s*"${escaped}"\\s*\\)`),
        ...handlerNames
            .filter((name) => name.trim().length > 0)
            .map((name) => new RegExp(`\\bfn\\s+${escapeRegex(name.trim())}\\b`)),
        new RegExp(`"${escaped}"`),
    ];

    const lines = rustText.split(/\r?\n/);
    for (const pattern of patterns) {
        for (let i = 0; i < lines.length; i++) {
            const match = pattern.exec(lines[i]);
            if (match) {
                return {
                    line: i,
                    character: match.index,
                };
            }
        }
    }

    return null;
}
