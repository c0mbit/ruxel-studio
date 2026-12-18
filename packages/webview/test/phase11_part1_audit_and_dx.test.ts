import assert from "node:assert/strict";
import test from "node:test";
import * as Y from "yjs";
import {
    cleanDocumentForSerialization,
    cleanWidgetNodeForSerialization,
    parseRuxDocument,
    serializeRuxDocument,
    type RuxDocument,
} from "@ruxel/shared-types";
import {
    CrdtDocumentBridge,
    CRDT_ORIGIN_INIT,
    CRDT_ORIGIN_LOCAL,
    CRDT_ORIGIN_REMOTE,
    reconcileChildrenArray,
    shouldDispatchCrdtDelta,
} from "../src/crdt/crdtBridge.ts";
import {
    setRemoteDocumentSyncHandler,
    useEditorStore,
} from "../src/state/editorStore.ts";
import { sharedCrdtBridge } from "../src/state/crdtStore.ts";
import { useHistoryStore } from "../src/state/historyStore.ts";
import { useViewportStore } from "../src/state/viewportStore.ts";
import { resolveParentNodeId } from "../src/viewport/DomWidgetRenderer.tsx";
import {
    setPresetIpcTransport,
    usePresetStore,
} from "../src/state/presetStore.ts";

function makeBaseDoc(children = []): RuxDocument {
    return {
        schema_version: "1.0.0",
        version: "0.1.0",
        metadata: {
            schema_version: "1.0.0",
            app_name: "AuditTest",
            app_version: "0.1.0",
            target_frameworks: ["iced"],
        },
        window: {
            title: "Test",
            initial_width: 800,
            initial_height: 600,
            resizable: true,
            scale_mode: "logical",
            transparent: false,
            decorations: true,
            always_on_top: false,
            fullscreen: false,
        },
        assets: { fonts: [], icons: [], images: [] },
        theme: {
            active_scheme: "dark",
            color_palettes: {
                light: {
                    primary: "#3b82f6",
                    on_primary: "#ffffff",
                    primary_container: "#dbeafe",
                    on_primary_container: "#1e3a8a",
                    secondary: "#64748b",
                    on_secondary: "#ffffff",
                    secondary_container: "#e2e8f0",
                    on_secondary_container: "#1e293b",
                    tertiary: "#8b5cf6",
                    on_tertiary: "#ffffff",
                    tertiary_container: "#ede9fe",
                    on_tertiary_container: "#4c1d95",
                    error: "#ef4444",
                    on_error: "#ffffff",
                    error_container: "#fee2e2",
                    on_error_container: "#7f1d1d",
                    surface: "#ffffff",
                    on_surface: "#09090b",
                    surface_variant: "#f4f4f5",
                    on_surface_variant: "#52525b",
                    background: "#ffffff",
                    on_background: "#09090b",
                    outline: "#d4d4d8",
                    outline_variant: "#e4e4e7",
                    shadow: "#000000",
                    scrim: "#000000",
                    inverse_surface: "#18181b",
                    inverse_on_surface: "#f4f4f5",
                    inverse_primary: "#93c5fd",
                },
                dark: {
                    primary: "#3b82f6",
                    on_primary: "#ffffff",
                    primary_container: "#1e3a8a",
                    on_primary_container: "#dbeafe",
                    secondary: "#94a3b8",
                    on_secondary: "#0f172a",
                    secondary_container: "#334155",
                    on_secondary_container: "#e2e8f0",
                    tertiary: "#a78bfa",
                    on_tertiary: "#2e1065",
                    tertiary_container: "#4c1d95",
                    on_tertiary_container: "#ede9fe",
                    error: "#f87171",
                    on_error: "#450a0a",
                    error_container: "#7f1d1d",
                    on_error_container: "#fee2e2",
                    surface: "#18181b",
                    on_surface: "#f4f4f5",
                    surface_variant: "#27272a",
                    on_surface_variant: "#a1a1aa",
                    background: "#09090b",
                    on_background: "#f4f4f5",
                    outline: "#3f3f46",
                    outline_variant: "#27272a",
                    shadow: "#000000",
                    scrim: "#000000",
                    inverse_surface: "#f4f4f5",
                    inverse_on_surface: "#18181b",
                    inverse_primary: "#1d4ed8",
                },
            },
            typography: {
                display_large: { font_family: "Inter", font_size: 57, font_weight: "normal", line_height: 64, letter_spacing: -0.25 },
                headline_medium: { font_family: "Inter", font_size: 28, font_weight: "semi_bold", line_height: 36, letter_spacing: 0 },
                title_medium: { font_family: "Inter", font_size: 16, font_weight: "medium", line_height: 24, letter_spacing: 0.15 },
                body_large: { font_family: "Inter", font_size: 16, font_weight: "normal", line_height: 24, letter_spacing: 0.5 },
                body_medium: { font_family: "Inter", font_size: 14, font_weight: "normal", line_height: 20, letter_spacing: 0.25 },
                label_large: { font_family: "Inter", font_size: 14, font_weight: "medium", line_height: 20, letter_spacing: 0.1 },
            },
            border_radii: { none: 0, sm: 4, md: 8, lg: 12, xl: 16, full: 9999 },
            shadows: [],
            spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 },
        },
        root: {
            id: "root",
            widget_type: "v_box",
            properties: {},
            children,
        },
    };
}

test("CRIT-02: shouldDispatchCrdtDelta emits only when multiplayer status is connected", () => {
    assert.equal(shouldDispatchCrdtDelta("connected"), true);
    assert.equal(shouldDispatchCrdtDelta("disconnected"), false);
    assert.equal(shouldDispatchCrdtDelta("connecting"), false);
    assert.equal(shouldDispatchCrdtDelta("error"), false);
});

test("CRIT-03: reconcileChildrenArray reorders in-place preserving Y.Map identity and concurrent peer edits", () => {
    const docA = makeBaseDoc([
        { id: "child_a", widget_type: "label", properties: { text: "A" } },
        { id: "child_b", widget_type: "label", properties: { text: "B" } },
        { id: "child_c", widget_type: "label", properties: { text: "C" } },
    ]);

    const ydocA = new Y.Doc();
    const bridgeA = new CrdtDocumentBridge(ydocA);
    bridgeA.syncFromLocalDocument(docA, CRDT_ORIGIN_INIT);

    const rootMap = ydocA.getMap("root");
    const childArray = rootMap.get("children") as Y.Array<Y.Map<unknown>>;
    const origMapA = childArray.get(0);
    const origMapB = childArray.get(1);
    const origMapC = childArray.get(2);

    const ydocB = new Y.Doc();
    const bridgeB = new CrdtDocumentBridge(ydocB);
    Y.applyUpdate(ydocB, Y.encodeStateAsUpdate(ydocA), CRDT_ORIGIN_INIT);

    let arrayDeleteOrInsertTriggered = false;
    childArray.observe((event) => {
        if (event.changes.deleted.size > 0 || event.changes.added.size > 0) {
            arrayDeleteOrInsertTriggered = true;
        }
    });

    const reorderedChildren = [
        { id: "child_c", widget_type: "label" as const, properties: { text: "C" } },
        { id: "child_a", widget_type: "label" as const, properties: { text: "A" } },
        { id: "child_b", widget_type: "label" as const, properties: { text: "B" } },
    ];
    ydocA.transact(() => {
        reconcileChildrenArray(reorderedChildren, childArray);
    }, CRDT_ORIGIN_LOCAL);

    assert.equal(arrayDeleteOrInsertTriggered, false);
    assert.equal(childArray.get(0), origMapA);
    assert.equal(childArray.get(1), origMapB);
    assert.equal(childArray.get(2), origMapC);

    const reorderedDoc = bridgeA.toRuxDocument()!;
    assert.deepEqual(
        reorderedDoc.root.children?.map((c) => c.id),
        ["child_c", "child_a", "child_b"]
    );

    const peerEditedB = makeBaseDoc([
        { id: "child_a", widget_type: "label", properties: { text: "A_FROM_PEER_B" } },
        { id: "child_b", widget_type: "label", properties: { text: "B" } },
        { id: "child_c", widget_type: "label", properties: { text: "C" } },
    ]);
    bridgeB.syncFromLocalDocument(peerEditedB, CRDT_ORIGIN_LOCAL);

    const deltaB = Y.encodeStateAsUpdate(ydocB, Y.encodeStateVector(ydocA));
    Y.applyUpdate(ydocA, deltaB, CRDT_ORIGIN_REMOTE);

    const mergedDoc = bridgeA.toRuxDocument()!;
    assert.deepEqual(
        mergedDoc.root.children?.map((c) => c.id),
        ["child_c", "child_a", "child_b"]
    );
    const mergedChildA = mergedDoc.root.children?.find((c) => c.id === "child_a");
    assert.equal(mergedChildA?.properties?.text, "A_FROM_PEER_B");
});

test("HIGH-01: lossless serialization preserves unknown custom keys across document, metadata, components, and nodes", () => {
    const rawDoc = {
        schema_version: "1.0.0",
        version: "0.2.0",
        custom_doc_extension: { feature: "enabled", tier: 3 },
        type: "v_box",
        props: { ignored: true },
        metadata: {
            name: "CustomApp",
            author: "Alex",
            custom_meta_tag: "enterprise",
        },
        window: {
            title: "Win",
            initial_width: 800,
            initial_height: 600,
            resizable: true,
            scale_mode: "logical",
            transparent: false,
            decorations: true,
            always_on_top: false,
            fullscreen: false,
        },
        assets: { fonts: [], icons: [], images: [] },
        theme: {},
        components: {
            Card: {
                name: "Card",
                custom_component_flag: "v2",
                root: {
                    id: "card_root",
                    type: "v_box",
                    props: { spacing: 4 },
                    custom_comp_node_key: 42,
                },
            },
        },
        root: {
            id: "root",
            type: "v_box",
            props: { padding: 8 },
            custom_root_extension: "keep_me",
            children: [
                {
                    id: "btn_1",
                    widget_type: "button",
                    properties: { text: "OK" },
                    custom_child_meta: { locked: true },
                },
            ],
        },
    };

    const parsed = parseRuxDocument(JSON.stringify(rawDoc)) as unknown as Record<string, unknown>;
    assert.ok(parsed);
    assert.deepEqual(parsed.custom_doc_extension, { feature: "enabled", tier: 3 });

    const cleaned = cleanDocumentForSerialization(parsed) as unknown as Record<string, unknown>;
    assert.deepEqual(cleaned.custom_doc_extension, { feature: "enabled", tier: 3 });
    assert.equal("type" in cleaned, false);
    assert.equal("props" in cleaned, false);

    const meta = cleaned.metadata as Record<string, unknown>;
    assert.equal(meta.app_name, "CustomApp");
    assert.equal(meta.custom_meta_tag, "enterprise");
    assert.equal("name" in meta, false);

    const root = cleaned.root as Record<string, unknown>;
    assert.equal(root.custom_root_extension, "keep_me");
    assert.equal("type" in root, false);
    assert.equal("props" in root, false);

    const cleanedChild = cleanWidgetNodeForSerialization(
        (root.children as Record<string, unknown>[])[0]
    ) as unknown as Record<string, unknown>;
    assert.deepEqual(cleanedChild.custom_child_meta, { locked: true });

    const comp = (cleaned.components as Record<string, Record<string, unknown>>).Card;
    assert.equal(comp.custom_component_flag, "v2");
    assert.equal((comp.root as Record<string, unknown>).custom_comp_node_key, 42);
});

test("HIGH-02 & MED-01: viewportStore closure cache updates reactively across deviceMode, orientation, and customDimensions", () => {
    const store = useViewportStore.getState();
    store.setDeviceMode("mobile");
    assert.deepEqual(useViewportStore.getState().getEffectiveDimensions(), {
        width: 375,
        height: 812,
    });
    store.toggleOrientation();
    assert.deepEqual(useViewportStore.getState().getEffectiveDimensions(), {
        width: 812,
        height: 375,
    });
    store.setDeviceMode("responsive");
    store.setCustomDimensions({ width: 960, height: 540 });
    const first = useViewportStore.getState().getEffectiveDimensions();
    const second = useViewportStore.getState().getEffectiveDimensions();
    assert.deepEqual(first, { width: 960, height: 540 });
    assert.equal(first, second);
    store.resetToDefaultResolution(1200, 800);
});

test("HIGH-03: resolveParentNodeId extracts nearest ancestor data-node-id or undefined", () => {
    const withParent = {
        parentElement: {
            closest: (selector: string) =>
                selector === "[data-node-id]"
                    ? { getAttribute: (attr: string) => (attr === "data-node-id" ? "parent_box" : null) }
                    : null,
        },
    };
    const withoutParent = {
        parentElement: {
            closest: () => null,
        },
    };

    assert.equal(resolveParentNodeId(withParent), "parent_box");
    assert.equal(resolveParentNodeId(withoutParent), undefined);
    assert.equal(resolveParentNodeId(null), undefined);
});

test("HIGH-04: remote CRDT update triggers DOCUMENT_CHANGE sync handler", () => {
    const syncedPayloads: { rawText: string; summary: string }[] = [];
    setRemoteDocumentSyncHandler((rawText, summary) => {
        syncedPayloads.push({ rawText, summary });
    });

    try {
        const base = makeBaseDoc([]);
        useEditorStore.getState().setInitialDocument(JSON.stringify(base), base, false, false);

        const peerYDoc = new Y.Doc();
        const peerBridge = new CrdtDocumentBridge(peerYDoc);
        Y.applyUpdate(
            peerYDoc,
            Y.encodeStateAsUpdate(sharedCrdtBridge.getYDoc()),
            CRDT_ORIGIN_INIT
        );

        const remoteDoc = makeBaseDoc([
            { id: "remote_btn_2", widget_type: "button", properties: { text: "Peer" } },
        ]);
        peerBridge.syncFromLocalDocument(remoteDoc, CRDT_ORIGIN_LOCAL);
        const delta = Y.encodeStateAsUpdate(
            peerYDoc,
            Y.encodeStateVector(sharedCrdtBridge.getYDoc())
        );

        Y.applyUpdate(sharedCrdtBridge.getYDoc(), delta, CRDT_ORIGIN_REMOTE);

        assert.ok(syncedPayloads.length >= 1);
        const last = syncedPayloads.at(-1)!;
        assert.equal(last.summary, "Remote CRDT Update");
        assert.ok(last.rawText.includes("remote_btn_2"));
    } finally {
        setRemoteDocumentSyncHandler(null);
    }
});

test("HIGH-04: local Undo and Redo synchronize reverted and restored AST back via DOCUMENT_CHANGE handler", () => {
    const syncedPayloads: { rawText: string; summary: string }[] = [];
    setRemoteDocumentSyncHandler((rawText, summary) => {
        syncedPayloads.push({ rawText, summary });
    });

    try {
        const base = makeBaseDoc([]);
        useEditorStore.getState().setInitialDocument(JSON.stringify(base), base, false, false);
        useHistoryStore.getState().bindUndoManager(sharedCrdtBridge.getUndoManager(), sharedCrdtBridge);
        useHistoryStore.getState().clear();
        useHistoryStore.getState().stopCapturing();

        const editedDoc = makeBaseDoc([
            { id: "undo_test_btn", widget_type: "button", properties: { text: "Undo Me" } },
        ]);
        sharedCrdtBridge.syncFromLocalDocument(editedDoc, CRDT_ORIGIN_LOCAL);
        useHistoryStore.getState().stopCapturing();

        syncedPayloads.length = 0;
        const poppedUndo = useHistoryStore.getState().undo();
        assert.ok(poppedUndo);
        assert.ok(syncedPayloads.length >= 1);
        assert.equal(useEditorStore.getState().document?.root.children?.length ?? 0, 0);
        assert.equal(syncedPayloads.at(-1)!.rawText.includes("undo_test_btn"), false);

        const poppedRedo = useHistoryStore.getState().redo();
        assert.ok(poppedRedo);
        assert.equal(useEditorStore.getState().document?.root.children?.length, 1);
        assert.ok(syncedPayloads.at(-1)!.rawText.includes("undo_test_btn"));
    } finally {
        setRemoteDocumentSyncHandler(null);
    }
});

test("LOW-01: presetStore proxies CRUD operations through extension IPC without direct fetch", async () => {
    const sentMessages: unknown[] = [];
    const originalFetch = globalThis.fetch;
    let fetchCalled = false;
    globalThis.fetch = (() => {
        fetchCalled = true;
        throw new Error("Direct webview fetch must not be called");
    }) as typeof fetch;

    setPresetIpcTransport((msg) => {
        sentMessages.push(msg);
        if (msg.type === "FETCH_PRESETS") {
            queueMicrotask(() => {
                usePresetStore.getState().handleFetchPresetsResult({
                    requestId: msg.requestId,
                    success: true,
                    presets: [
                        {
                            id: "preset_1",
                            name: "Card Preset",
                            description: "Desc",
                            category: "Cards",
                            author: "Dev",
                            createdAt: "2026-01-01",
                            tags: ["ui"],
                            rootNode: { id: "card", widget_type: "v_box", properties: {} },
                        },
                    ],
                });
            });
        } else if (msg.type === "SAVE_PRESET") {
            queueMicrotask(() => {
                usePresetStore.getState().handleSavePresetResult({
                    requestId: msg.requestId,
                    success: true,
                    preset: {
                        id: "preset_2",
                        name: msg.preset.name,
                        description: msg.preset.description ?? "",
                        category: msg.preset.category ?? "General",
                        author: msg.preset.author ?? "Dev",
                        createdAt: "2026-01-02",
                        tags: msg.preset.tags ?? [],
                        rootNode: msg.preset.rootNode,
                    },
                });
            });
        } else if (msg.type === "DELETE_PRESET") {
            queueMicrotask(() => {
                usePresetStore.getState().handleDeletePresetResult({
                    requestId: msg.requestId,
                    success: true,
                    presetId: msg.presetId,
                });
            });
        }
    });

    try {
        await usePresetStore.getState().fetchPresets();
        assert.equal(usePresetStore.getState().presets.length, 1);
        assert.equal(usePresetStore.getState().presets[0].id, "preset_1");

        const saved = await usePresetStore.getState().savePreset({
            name: "New Preset",
            rootNode: { id: "btn", widget_type: "button", properties: { text: "Go" } },
        });
        assert.equal(saved?.id, "preset_2");
        assert.equal(usePresetStore.getState().presets.length, 2);

        const deleted = await usePresetStore.getState().deletePreset("preset_1");
        assert.equal(deleted, true);
        assert.equal(usePresetStore.getState().presets.length, 1);
        assert.equal(usePresetStore.getState().presets[0].id, "preset_2");

        assert.equal(fetchCalled, false);
        assert.equal(sentMessages.length, 3);
    } finally {
        setPresetIpcTransport(null);
        globalThis.fetch = originalFetch;
    }
});

test("CHECK-1: reordered widgets serialize without internal _order while custom user fields survive the CRDT round trip", () => {
    const initial = makeBaseDoc([
        { id: "w_a", widget_type: "label", properties: { text: "A" }, custom_tag: { owner: "alpha" } } as never,
        { id: "w_b", widget_type: "label", properties: { text: "B" }, _user_private: "keep" } as never,
        { id: "w_c", widget_type: "label", properties: { text: "C" } },
    ]);
    const bridge = new CrdtDocumentBridge(new Y.Doc());
    bridge.syncFromLocalDocument(initial, CRDT_ORIGIN_INIT);

    const reordered = makeBaseDoc([
        initial.root.children![2],
        initial.root.children![0],
        initial.root.children![1],
    ]);
    bridge.syncFromLocalDocument(reordered, CRDT_ORIGIN_LOCAL);

    const roundTripped = bridge.toRuxDocument()!;
    assert.deepEqual(
        roundTripped.root.children!.map((c) => c.id),
        ["w_c", "w_a", "w_b"]
    );

    const serialized = serializeRuxDocument(roundTripped);
    assert.equal(serialized.includes("_order"), false);

    const parsed = JSON.parse(serialized);
    const byId = Object.fromEntries(
        parsed.root.children.map((c: Record<string, unknown>) => [c.id, c])
    );
    assert.deepEqual(byId.w_a.custom_tag, { owner: "alpha" });
    assert.equal(byId.w_b._user_private, "keep");

    const dirty = {
        ...parsed,
        root: {
            ...parsed.root,
            _order: 7,
            children: parsed.root.children.map((c: Record<string, unknown>, i: number) => ({
                ...c,
                _order: i,
            })),
        },
    };
    assert.equal(serializeRuxDocument(dirty).includes("_order"), false);
    assert.equal(JSON.stringify(parseRuxDocument(JSON.stringify(dirty))).includes("_order"), false);
});
