import type {
    ComponentDefinition,
    RuxDocument,
    WidgetNode,
} from "@ruxel/shared-types";
import { findNodeById, updateNodeProperty } from "./treeTraversal.ts";
import { collectAllIds } from "./widgetFactory.ts";

export interface PrefabSummary {
    readonly name: string;
    readonly description?: string;
    readonly props: readonly string[];
    readonly definition: ComponentDefinition;
}

export function sanitizePrefabName(raw: string): string {
    const words = raw
        .trim()
        .split(/[^a-zA-Z0-9]+/)
        .filter((w) => w.length > 0);
    if (words.length === 0) {
        return "CustomPrefab";
    }
    const pascal = words
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join("");
    return /^[0-9]/.test(pascal) ? `Prefab${pascal}` : pascal;
}

export function listPrefabs(doc: RuxDocument): readonly PrefabSummary[] {
    const entries = Object.entries(doc.components ?? {});
    return entries.map(([name, definition]) => ({
        name,
        description: definition.description,
        props: definition.props ?? [],
        definition,
    }));
}

export function createPrefabInstanceNode(
    prefabName: string,
    existingIds: Set<string>
): WidgetNode {
    const base = prefabName
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_");
    let count = 1;
    let id = `${base || "prefab"}_${count}`;
    while (existingIds.has(id)) {
        count += 1;
        id = `${base || "prefab"}_${count}`;
    }
    existingIds.add(id);

    return {
        id,
        widget_type: "custom_component",
        properties: {
            custom_type: prefabName,
        },
        events: {},
        bindings: {},
        animations: [],
        children: [],
    };
}

export function saveSelectionAsPrefab(
    doc: RuxDocument,
    nodeId: string,
    rawName: string,
    options?: {
        readonly description?: string;
        readonly replaceWithInstance?: boolean;
    }
): { readonly doc: RuxDocument; readonly prefabName: string; readonly instanceId?: string } {
    const target = findNodeById(doc.root, nodeId);
    if (!target) {
        return { doc, prefabName: sanitizePrefabName(rawName) };
    }

    const prefabName = sanitizePrefabName(rawName);
    const clonedRoot = JSON.parse(JSON.stringify(target)) as WidgetNode;
    const componentDef: ComponentDefinition = {
        name: prefabName,
        root: clonedRoot,
        ...(options?.description?.trim() ? { description: options.description.trim() } : {}),
        props: [],
    };

    const nextComponents: Record<string, ComponentDefinition> = {
        ...(doc.components ?? {}),
        [prefabName]: componentDef,
    };

    let nextRoot = doc.root;
    let instanceId: string | undefined;

    if (options?.replaceWithInstance && nodeId !== doc.root.id) {
        const existingIds = collectAllIds(doc.root);
        const instance = createPrefabInstanceNode(prefabName, existingIds);
        instanceId = instance.id;
        nextRoot = updateNodeProperty(doc.root, nodeId, () => instance);
    }

    return {
        doc: {
            ...doc,
            root: nextRoot,
            components: nextComponents,
        },
        prefabName,
        instanceId,
    };
}

export function deletePrefab(doc: RuxDocument, prefabName: string): RuxDocument {
    if (!doc.components || !(prefabName in doc.components)) {
        return doc;
    }
    const nextComponents: Record<string, ComponentDefinition> = {};
    for (const [key, value] of Object.entries(doc.components)) {
        if (key !== prefabName) {
            nextComponents[key] = value;
        }
    }
    return {
        ...doc,
        components: nextComponents,
    };
}
