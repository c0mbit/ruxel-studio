import * as Y from "yjs";
import {
    type RuxDocument,
    type WidgetNode,
    type WidgetType,
    type WidgetLayout,
    type WidgetProperties,
    type WidgetEvents,
    type WidgetBindings,
    type AnimationDefinition,
    type CanvasAnnotation,
    type ScreenDefinition,
    type ProjectMetadata,
    type WindowConfig,
    type AssetRegistry,
    type ThemeConfig,
    type RoomConnectionStatus,
    type I18nConfig,
    createDefaultTheme,
} from "@ruxel/shared-types";

export const CRDT_ORIGIN_LOCAL = "zustand-local";
export const CRDT_ORIGIN_REMOTE = "crdt-remote";
export const CRDT_ORIGIN_INIT = "crdt-init";

export function shouldDispatchCrdtDelta(status: RoomConnectionStatus): boolean {
    return status === "connected";
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
    let binary = "";
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return typeof window !== "undefined" && window.btoa
        ? window.btoa(binary)
        : Buffer.from(bytes).toString("base64");
}

export function base64ToUint8Array(base64: string): Uint8Array {
    const binary = typeof window !== "undefined" && window.atob
        ? window.atob(base64)
        : Buffer.from(base64, "base64").toString("binary");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

const RESERVED_NODE_KEYS: ReadonlySet<string> = new Set([
    "id",
    "widget_type",
    "slot",
    "properties",
    "layout",
    "events",
    "bindings",
    "animations",
    "children",
]);

const EXTRA_KEY_PREFIX = "x:";

function collectExtraFields(node: WidgetNode): Record<string, unknown> {
    const extras: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node as unknown as Record<string, unknown>)) {
        if (RESERVED_NODE_KEYS.has(key) || key === "_order" || value === undefined) {
            continue;
        }
        extras[key] = value;
    }
    return extras;
}

function syncExtraFields(node: WidgetNode, targetMap: Y.Map<unknown>): void {
    const extras = collectExtraFields(node);
    const staleKeys: string[] = [];
    targetMap.forEach((_, key) => {
        if (key.startsWith(EXTRA_KEY_PREFIX) && !(key.slice(EXTRA_KEY_PREFIX.length) in extras)) {
            staleKeys.push(key);
        }
    });
    for (const key of staleKeys) {
        targetMap.delete(key);
    }
    for (const [key, value] of Object.entries(extras)) {
        const yKey = `${EXTRA_KEY_PREFIX}${key}`;
        if (JSON.stringify(targetMap.get(yKey)) !== JSON.stringify(value)) {
            targetMap.set(yKey, value);
        }
    }
}

function readExtraFields(map: Y.Map<unknown>): Record<string, unknown> {
    const extras: Record<string, unknown> = {};
    map.forEach((value, key) => {
        if (key.startsWith(EXTRA_KEY_PREFIX)) {
            extras[key.slice(EXTRA_KEY_PREFIX.length)] = value;
        }
    });
    return extras;
}

export function populateWidgetNodeToYMap(
    node: WidgetNode,
    targetMap: Y.Map<unknown>
): void {
    targetMap.set("id", node.id);
    targetMap.set("widget_type", node.widget_type);
    if (node.slot) {
        targetMap.set("slot", node.slot);
    } else {
        targetMap.delete("slot");
    }
    syncExtraFields(node, targetMap);

    const propMap = new Y.Map<unknown>();
    targetMap.set("properties", propMap);
    if (node.properties) {
        for (const [key, value] of Object.entries(node.properties)) {
            propMap.set(key, value);
        }
    }

    const layoutMap = new Y.Map<unknown>();
    targetMap.set("layout", layoutMap);
    if (node.layout) {
        for (const [key, value] of Object.entries(node.layout)) {
            layoutMap.set(key, value);
        }
    }

    const eventMap = new Y.Map<unknown>();
    targetMap.set("events", eventMap);
    if (node.events) {
        for (const [key, value] of Object.entries(node.events)) {
            eventMap.set(key, value);
        }
    }

    const bindingsMap = new Y.Map<unknown>();
    targetMap.set("bindings", bindingsMap);
    if (node.bindings) {
        for (const [key, value] of Object.entries(node.bindings)) {
            bindingsMap.set(key, value);
        }
    }

    const animArray = new Y.Array<unknown>();
    targetMap.set("animations", animArray);
    if (node.animations && node.animations.length > 0) {
        animArray.push([...node.animations]);
    }

    const childrenArray = new Y.Array<Y.Map<unknown>>();
    targetMap.set("children", childrenArray);
    if (node.children && node.children.length > 0) {
        for (let idx = 0; idx < node.children.length; idx++) {
            const child = node.children[idx];
            const childMap = new Y.Map<unknown>();
            childrenArray.push([childMap]);
            populateWidgetNodeToYMap(child, childMap);
            childMap.set("_order", idx);
        }
    }
}

export function widgetNodeToYMap(node: WidgetNode): Y.Map<unknown> {
    const map = new Y.Map<unknown>();
    populateWidgetNodeToYMap(node, map);
    return map;
}

export function yMapToWidgetNode(map: Y.Map<unknown>): WidgetNode {
    const id = (map.get("id") as string) || "";
    const widgetType = (map.get("widget_type") as WidgetType) || "v_box";
    const slot = (map.get("slot") as string | undefined) ?? undefined;

    const propMap = map.get("properties") as Y.Map<unknown> | undefined;
    const properties: Record<string, unknown> = {};
    if (propMap && typeof propMap.forEach === "function") {
        propMap.forEach((v, k) => {
            properties[k] = v;
        });
    }

    const layoutMap = map.get("layout") as Y.Map<unknown> | undefined;
    const layout: Record<string, unknown> = {};
    if (layoutMap && typeof layoutMap.forEach === "function") {
        layoutMap.forEach((v, k) => {
            layout[k] = v;
        });
    }

    const eventMap = map.get("events") as Y.Map<unknown> | undefined;
    const events: Record<string, unknown> = {};
    if (eventMap && typeof eventMap.forEach === "function") {
        eventMap.forEach((v, k) => {
            events[k] = v;
        });
    }

    const bindingsMap = map.get("bindings") as Y.Map<unknown> | undefined;
    const bindings: Record<string, unknown> = {};
    if (bindingsMap && typeof bindingsMap.forEach === "function") {
        bindingsMap.forEach((v, k) => {
            bindings[k] = v;
        });
    }

    const animArray = map.get("animations") as Y.Array<unknown> | undefined;
    const animations =
        animArray && typeof animArray.toArray === "function"
            ? (animArray.toArray() as AnimationDefinition[])
            : undefined;

    const childArray = map.get("children") as Y.Array<Y.Map<unknown>> | undefined;
    const childEntries: { order: number; arrIdx: number; map: Y.Map<unknown> }[] = [];
    if (childArray && typeof childArray.forEach === "function") {
        let arrIdx = 0;
        childArray.forEach((childMap) => {
            if (childMap instanceof Y.Map) {
                const rawOrder = childMap.get("_order");
                const order = typeof rawOrder === "number" ? rawOrder : arrIdx;
                childEntries.push({ order, arrIdx, map: childMap });
            }
            arrIdx++;
        });
    }
    childEntries.sort((a, b) => (a.order !== b.order ? a.order - b.order : a.arrIdx - b.arrIdx));
    const children: WidgetNode[] = childEntries.map((entry) => yMapToWidgetNode(entry.map));

    return {
        ...readExtraFields(map),
        id,
        widget_type: widgetType,
        ...(slot ? { slot } : {}),
        properties: properties as unknown as WidgetProperties,
        layout: layout as unknown as WidgetLayout,
        ...(Object.keys(events).length > 0 ? { events: events as unknown as WidgetEvents } : {}),
        ...(Object.keys(bindings).length > 0 ? { bindings: bindings as unknown as WidgetBindings } : {}),
        ...(animations && animations.length > 0 ? { animations } : {}),
        ...(children.length > 0 ? { children } : {}),
    };
}

export function reconcileChildrenArray(
    incomingChildren: readonly WidgetNode[],
    childArray: Y.Array<Y.Map<unknown>>
): void {
    const incomingIds = new Set(incomingChildren.map((c) => c.id));

    for (let i = childArray.length - 1; i >= 0; i--) {
        const item = childArray.get(i);
        const itemId = item instanceof Y.Map ? (item.get("id") as string | undefined) : undefined;
        if (!itemId || !incomingIds.has(itemId)) {
            childArray.delete(i, 1);
        }
    }

    const existingById = new Map<string, Y.Map<unknown>>();
    for (let i = 0; i < childArray.length; i++) {
        const item = childArray.get(i);
        if (item instanceof Y.Map) {
            const id = item.get("id");
            if (typeof id === "string" && !existingById.has(id)) {
                existingById.set(id, item);
            }
        }
    }

    for (let targetOrder = 0; targetOrder < incomingChildren.length; targetOrder++) {
        const inc = incomingChildren[targetOrder];
        const existingMap = existingById.get(inc.id);
        if (existingMap) {
            if (existingMap.get("_order") !== targetOrder) {
                existingMap.set("_order", targetOrder);
            }
            reconcileWidgetNodeToYMap(inc, existingMap);
        } else {
            const newMap = new Y.Map<unknown>();
            const insertPos = Math.min(targetOrder, childArray.length);
            childArray.insert(insertPos, [newMap]);
            populateWidgetNodeToYMap(inc, newMap);
            newMap.set("_order", targetOrder);
            existingById.set(inc.id, newMap);
        }
    }
}

export function reconcileWidgetNodeToYMap(
    node: WidgetNode,
    yMap: Y.Map<unknown>
): void {
    if (yMap.get("id") !== node.id) {
        yMap.set("id", node.id);
    }
    if (yMap.get("widget_type") !== node.widget_type) {
        yMap.set("widget_type", node.widget_type);
    }
    if (node.slot) {
        if (yMap.get("slot") !== node.slot) {
            yMap.set("slot", node.slot);
        }
    } else {
        yMap.delete("slot");
    }
    syncExtraFields(node, yMap);

    let propMap = yMap.get("properties") as Y.Map<unknown> | undefined;
    if (!propMap || !(propMap instanceof Y.Map)) {
        propMap = new Y.Map<unknown>();
        yMap.set("properties", propMap);
    }
    const incomingProps = (node.properties ?? {}) as Record<string, unknown>;
    const existingKeys = new Set<string>();
    propMap.forEach((_, k) => existingKeys.add(k));

    for (const [key, value] of Object.entries(incomingProps)) {
        if (JSON.stringify(propMap.get(key)) !== JSON.stringify(value)) {
            propMap.set(key, value);
        }
        existingKeys.delete(key);
    }
    for (const key of existingKeys) {
        propMap.delete(key);
    }

    let layoutMap = yMap.get("layout") as Y.Map<unknown> | undefined;
    if (!layoutMap || !(layoutMap instanceof Y.Map)) {
        layoutMap = new Y.Map<unknown>();
        yMap.set("layout", layoutMap);
    }
    const incomingLayout = (node.layout ?? {}) as Record<string, unknown>;
    const existingLayoutKeys = new Set<string>();
    layoutMap.forEach((_, k) => existingLayoutKeys.add(k));

    for (const [key, value] of Object.entries(incomingLayout)) {
        if (JSON.stringify(layoutMap.get(key)) !== JSON.stringify(value)) {
            layoutMap.set(key, value);
        }
        existingLayoutKeys.delete(key);
    }
    for (const key of existingLayoutKeys) {
        layoutMap.delete(key);
    }

    let eventMap = yMap.get("events") as Y.Map<unknown> | undefined;
    if (!eventMap || !(eventMap instanceof Y.Map)) {
        eventMap = new Y.Map<unknown>();
        yMap.set("events", eventMap);
    }
    const incomingEvents = (node.events ?? {}) as Record<string, unknown>;
    const existingEventKeys = new Set<string>();
    eventMap.forEach((_, k) => existingEventKeys.add(k));

    for (const [key, value] of Object.entries(incomingEvents)) {
        if (JSON.stringify(eventMap.get(key)) !== JSON.stringify(value)) {
            eventMap.set(key, value);
        }
        existingEventKeys.delete(key);
    }
    for (const key of existingEventKeys) {
        eventMap.delete(key);
    }

    let bindingsMap = yMap.get("bindings") as Y.Map<unknown> | undefined;
    if (!bindingsMap || !(bindingsMap instanceof Y.Map)) {
        bindingsMap = new Y.Map<unknown>();
        yMap.set("bindings", bindingsMap);
    }
    const incomingBindings = (node.bindings ?? {}) as Record<string, unknown>;
    const existingBindingsKeys = new Set<string>();
    bindingsMap.forEach((_, k) => existingBindingsKeys.add(k));

    for (const [key, value] of Object.entries(incomingBindings)) {
        if (JSON.stringify(bindingsMap.get(key)) !== JSON.stringify(value)) {
            bindingsMap.set(key, value);
        }
        existingBindingsKeys.delete(key);
    }
    for (const key of existingBindingsKeys) {
        bindingsMap.delete(key);
    }

    let animArray = yMap.get("animations") as Y.Array<unknown> | undefined;
    if (!animArray || !(animArray instanceof Y.Array)) {
        animArray = new Y.Array<unknown>();
        yMap.set("animations", animArray);
    }
    const incomingAnimations = node.animations ?? [];
    if (JSON.stringify(animArray.toArray()) !== JSON.stringify(incomingAnimations)) {
        animArray.delete(0, animArray.length);
        if (incomingAnimations.length > 0) {
            animArray.push([...incomingAnimations]);
        }
    }

    let childArray = yMap.get("children") as Y.Array<Y.Map<unknown>> | undefined;
    if (!childArray || !(childArray instanceof Y.Array)) {
        childArray = new Y.Array<Y.Map<unknown>>();
        yMap.set("children", childArray);
    }

    const incomingChildren = node.children ?? [];
    reconcileChildrenArray(incomingChildren, childArray);
}

export interface CrdtBridgeOptions {
    readonly ydoc?: Y.Doc;
    readonly trackedOrigins?: Set<unknown>;
    readonly captureTimeout?: number;
}

export class CrdtDocumentBridge {
    private readonly ydoc: Y.Doc;
    private readonly undoManager: Y.UndoManager;
    private onRemoteUpdateCallback: ((doc: RuxDocument, originType?: "undo" | "remote") => void) | null = null;
    private isApplyingLocal = false;
    private readonly localDeltaListeners = new Set<(delta: Uint8Array, stateVector: Uint8Array) => void>();

    constructor(ydocOrOptions?: Y.Doc | CrdtBridgeOptions) {
        let doc: Y.Doc;
        let trackedOrigins: Set<unknown> | undefined;
        let captureTimeout = 300;

        if (ydocOrOptions instanceof Y.Doc) {
            doc = ydocOrOptions;
        } else if (ydocOrOptions && typeof ydocOrOptions === "object") {
            doc = ydocOrOptions.ydoc ?? new Y.Doc();
            trackedOrigins = ydocOrOptions.trackedOrigins;
            if (ydocOrOptions.captureTimeout !== undefined) {
                captureTimeout = ydocOrOptions.captureTimeout;
            }
        } else {
            doc = new Y.Doc();
        }

        this.ydoc = doc;

        const rootMap = this.ydoc.getMap<unknown>("root");
        const compMap = this.ydoc.getMap<unknown>("components");
        const themeMap = this.ydoc.getMap<unknown>("theme");
        const metaMap = this.ydoc.getMap<unknown>("meta");

        this.undoManager = new Y.UndoManager([rootMap, compMap, themeMap, metaMap], {
            trackedOrigins: trackedOrigins ?? new Set([CRDT_ORIGIN_LOCAL]),
            captureTimeout,
        });

        this.ydoc.on("afterTransaction", (transaction) => {
            if (
                transaction.origin !== CRDT_ORIGIN_LOCAL &&
                transaction.origin !== CRDT_ORIGIN_INIT &&
                !this.isApplyingLocal
            ) {
                const updatedDoc = this.toRuxDocument();
                if (updatedDoc && this.onRemoteUpdateCallback) {
                    const originType = transaction.origin === this.undoManager ? "undo" : "remote";
                    this.onRemoteUpdateCallback(updatedDoc, originType);
                }
            }
        });

        this.ydoc.on("update", (update: Uint8Array, origin: unknown) => {
            if (origin !== CRDT_ORIGIN_REMOTE && origin !== CRDT_ORIGIN_INIT) {
                const sv = Y.encodeStateVector(this.ydoc);
                for (const listener of this.localDeltaListeners) {
                    listener(update, sv);
                }
            }
        });
    }

    public getYDoc(): Y.Doc {
        return this.ydoc;
    }

    public getUndoManager(): Y.UndoManager {
        return this.undoManager;
    }

    public onLocalDelta(listener: (delta: Uint8Array, stateVector: Uint8Array) => void): () => void {
        this.localDeltaListeners.add(listener);
        return () => {
            this.localDeltaListeners.delete(listener);
        };
    }

    public setOnRemoteUpdate(callback: (doc: RuxDocument, originType?: "undo" | "remote") => void): void {
        this.onRemoteUpdateCallback = callback;
    }

    public syncFromLocalDocument(document: RuxDocument, origin: unknown = CRDT_ORIGIN_LOCAL): void {
        this.isApplyingLocal = true;
        try {
            this.ydoc.transact(() => {
                const metaMap = this.ydoc.getMap<unknown>("meta");
                if (document.$schema && metaMap.get("$schema") !== document.$schema) {
                    metaMap.set("$schema", document.$schema);
                }
                if (document.schema_version && metaMap.get("schema_version") !== document.schema_version) {
                    metaMap.set("schema_version", document.schema_version);
                }
                if (document.version && metaMap.get("version") !== document.version) {
                    metaMap.set("version", document.version);
                }
                if (JSON.stringify(metaMap.get("metadata")) !== JSON.stringify(document.metadata)) {
                    metaMap.set("metadata", document.metadata);
                }
                if (JSON.stringify(metaMap.get("window")) !== JSON.stringify(document.window)) {
                    metaMap.set("window", document.window);
                }
                if (JSON.stringify(metaMap.get("assets")) !== JSON.stringify(document.assets)) {
                    metaMap.set("assets", document.assets);
                }
                if (document.i18n !== undefined) {
                    if (JSON.stringify(metaMap.get("i18n")) !== JSON.stringify(document.i18n)) {
                        metaMap.set("i18n", document.i18n);
                    }
                } else if (metaMap.has("i18n")) {
                    metaMap.delete("i18n");
                }
                if (document.annotations !== undefined && document.annotations.length > 0) {
                    if (JSON.stringify(metaMap.get("annotations")) !== JSON.stringify(document.annotations)) {
                        metaMap.set("annotations", document.annotations);
                    }
                } else if (metaMap.has("annotations")) {
                    metaMap.delete("annotations");
                }
                if (document.screens !== undefined && document.screens.length > 0) {
                    if (JSON.stringify(metaMap.get("screens")) !== JSON.stringify(document.screens)) {
                        metaMap.set("screens", document.screens);
                    }
                } else if (metaMap.has("screens")) {
                    metaMap.delete("screens");
                }
                if (document.active_screen !== undefined) {
                    if (metaMap.get("active_screen") !== document.active_screen) {
                        metaMap.set("active_screen", document.active_screen);
                    }
                } else if (metaMap.has("active_screen")) {
                    metaMap.delete("active_screen");
                }

                const themeMap = this.ydoc.getMap<unknown>("theme");
                if (JSON.stringify(themeMap.toJSON()) !== JSON.stringify(document.theme)) {
                    for (const [k, v] of Object.entries(document.theme)) {
                        themeMap.set(k, v);
                    }
                }

                const compMap = this.ydoc.getMap<unknown>("components");
                const incomingComps = document.components ?? {};
                const existingCompKeys = new Set<string>();
                compMap.forEach((_, k) => existingCompKeys.add(k));
                for (const [k, v] of Object.entries(incomingComps)) {
                    if (JSON.stringify(compMap.get(k)) !== JSON.stringify(v)) {
                        compMap.set(k, v);
                    }
                    existingCompKeys.delete(k);
                }
                for (const k of existingCompKeys) {
                    compMap.delete(k);
                }

                let rootMap = this.ydoc.getMap<unknown>("root");
                if (!rootMap.get("id")) {
                    populateWidgetNodeToYMap(document.root, rootMap);
                } else {
                    reconcileWidgetNodeToYMap(document.root, rootMap);
                }
            }, origin);
        } finally {
            this.isApplyingLocal = false;
        }
    }

    public toRuxDocument(): RuxDocument | null {
        const rootMap = this.ydoc.getMap<unknown>("root");
        if (!rootMap.get("id")) {
            return null;
        }

        const root = yMapToWidgetNode(rootMap);
        const metaMap = this.ydoc.getMap<unknown>("meta");
        const $schema = metaMap.get("$schema") as string | undefined;
        const schemaVersion = metaMap.get("schema_version") as string | undefined;
        const docVersion = metaMap.get("version") as string | undefined;
        const i18n = metaMap.get("i18n") as I18nConfig | undefined;
        const annotations = metaMap.get("annotations") as readonly CanvasAnnotation[] | undefined;
        const screens = metaMap.get("screens") as readonly ScreenDefinition[] | undefined;
        const activeScreen = metaMap.get("active_screen") as string | undefined;
        const metadata = (metaMap.get("metadata") as ProjectMetadata) ?? {
            name: "RuxelProject",
            version: "0.1.0",
        };
        const windowProps = (metaMap.get("window") as WindowConfig) ?? {
            title: "Ruxel App",
            width: 800,
            height: 600,
            resizable: true,
        };
        const assets = (metaMap.get("assets") as AssetRegistry) ?? {
            fonts: [],
            icons: [],
            images: [],
            models3d: [],
        };

        const themeMap = this.ydoc.getMap<unknown>("theme");
        const rawTheme = (themeMap.toJSON() as Partial<ThemeConfig>) || {};
        const defaultTheme = createDefaultTheme();
        const theme: ThemeConfig = {
            active_scheme: rawTheme.active_scheme ?? defaultTheme.active_scheme,
            color_palettes: rawTheme.color_palettes ?? defaultTheme.color_palettes,
            typography: rawTheme.typography ?? defaultTheme.typography,
            border_radii: rawTheme.border_radii ?? defaultTheme.border_radii,
            shadows: rawTheme.shadows ?? defaultTheme.shadows,
            spacing: rawTheme.spacing ?? defaultTheme.spacing,
        };

        const compMap = this.ydoc.getMap<unknown>("components");
        const componentsJson = compMap.toJSON() as Record<string, any>;
        const components = Object.keys(componentsJson).length > 0 ? componentsJson : undefined;

        return {
            ...($schema ? { $schema } : {}),
            ...(schemaVersion ? { schema_version: schemaVersion } : {}),
            ...(docVersion ? { version: docVersion } : {}),
            metadata,
            window: windowProps,
            assets,
            ...(i18n ? { i18n } : {}),
            ...(annotations && annotations.length > 0 ? { annotations } : {}),
            ...(screens && screens.length > 0 ? { screens } : {}),
            ...(activeScreen ? { active_screen: activeScreen } : {}),
            theme,
            ...(components ? { components } : {}),
            root,
        };
    }
}

export const sharedCrdtBridge = new CrdtDocumentBridge();
