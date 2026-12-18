import type { RuxDocument, WidgetNode } from "@ruxel/shared-types";
import { collectAllIds, isContainerWidget } from "./widgetFactory";

function makeUniqueNodeTree(node: WidgetNode, usedIds: Set<string>): WidgetNode {
    let baseId = node.id.replace(/_\d+$/, "") || "ai_node";
    let candidate = node.id;
    let counter = 1;
    while (usedIds.has(candidate)) {
        candidate = `${baseId}_${counter++}`;
    }
    usedIds.add(candidate);

    const children = node.children
        ? node.children.map((child) => makeUniqueNodeTree(child, usedIds))
        : [];

    return {
        ...node,
        id: candidate,
        children,
    };
}

function findParentContainerId(
    current: WidgetNode,
    targetId: string
): string | null {
    if (!current.children) return null;
    for (const child of current.children) {
        if (child.id === targetId) {
            return current.id;
        }
        const nested = findParentContainerId(child, targetId);
        if (nested) return nested;
    }
    return null;
}

function findNode(current: WidgetNode, targetId: string): WidgetNode | null {
    if (current.id === targetId) return current;
    if (!current.children) return null;
    for (const child of current.children) {
        const found = findNode(child, targetId);
        if (found) return found;
    }
    return null;
}

function insertChildIntoContainer(
    current: WidgetNode,
    containerId: string,
    childToInsert: WidgetNode
): WidgetNode {
    if (current.id === containerId) {
        return {
            ...current,
            children: [...(current.children ?? []), childToInsert],
        };
    }
    if (!current.children || current.children.length === 0) {
        return current;
    }
    let changed = false;
    const nextChildren = current.children.map((child) => {
        const updated = insertChildIntoContainer(child, containerId, childToInsert);
        if (updated !== child) changed = true;
        return updated;
    });
    return changed ? { ...current, children: nextChildren } : current;
}

export function applyAiGenerationToDocument(
    doc: RuxDocument,
    result: {
        readonly mode: "replace" | "insert";
        readonly document?: RuxDocument;
        readonly widgetNode?: WidgetNode;
        readonly targetParentId?: string;
    }
): RuxDocument {
    if (result.mode === "replace" && result.document) {
        return {
            ...doc,
            ...result.document,
            $schema: result.document.$schema ?? doc.$schema,
            metadata: result.document.metadata ?? doc.metadata,
            assets: result.document.assets ?? doc.assets,
            theme: result.document.theme ?? doc.theme,
            root: result.document.root,
        };
    }

    if (result.mode === "insert" && result.widgetNode) {
        const usedIds = collectAllIds(doc.root);
        const uniqueNode = makeUniqueNodeTree(result.widgetNode, usedIds);

        let containerId = doc.root.id;
        if (result.targetParentId) {
            const target = findNode(doc.root, result.targetParentId);
            if (target) {
                if (isContainerWidget(target.widget_type)) {
                    containerId = target.id;
                } else {
                    containerId = findParentContainerId(doc.root, target.id) ?? doc.root.id;
                }
            }
        }

        return {
            ...doc,
            root: insertChildIntoContainer(doc.root, containerId, uniqueNode),
        };
    }

    return doc;
}
