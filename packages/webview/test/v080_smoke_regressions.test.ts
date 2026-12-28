import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createDefaultStarterDocument,
    serializeRuxDocument,
    type WidgetNode,
} from "@ruxel/shared-types";
import { useEditorStore } from "../src/state/editorStore.ts";
import {
    addCanvasAnnotation,
    buildClientAgentFeedbackPrompt,
    buildClientWireframePreviewJson,
    getActiveAnnotations,
} from "../src/utils/agentExport.ts";
import { copyTextWithFallback } from "../src/utils/clipboard.ts";
import {
    addScreen,
    extractStoryboardGraph,
    getPreviewFlowState,
    linkWidgetToScreen,
} from "../src/utils/storyboard.ts";
import {
    computeNodeStyle,
    getButtonClasses,
    getContainerClasses,
} from "../src/viewport/DomWidgetRenderer.tsx";
import { applyCanvasDragToRoot } from "../src/viewport/ViewportContainer.tsx";
import {
    CANVAS_OVERLAY_POINTER_EVENTS,
    Z_INDEX_CANVAS_CONTENT,
    Z_INDEX_CANVAS_OVERLAY,
    Z_INDEX_MODAL,
    Z_INDEX_PIN_MARKERS,
    Z_INDEX_PIN_POPOVER,
    Z_INDEX_TOOLBAR,
    Z_INDEX_TOOLBAR_MENU,
    computeClampedPopoverPosition,
} from "../src/viewport/layers.ts";

test("feedback pins survive store serialization roundtrip and appear in agent export and prompt", () => {
    const starter = createDefaultStarterDocument("PinSyncApp", "iced");
    useEditorStore.getState().setInitialDocument(serializeRuxDocument(starter), starter, false, false);

    const updated = addCanvasAnnotation(starter, "action_button", "Make button wider", "spacing");
    const serialized = serializeRuxDocument(updated);
    useEditorStore.getState().setRawText(serialized);

    const storeDoc = useEditorStore.getState().document;
    assert.ok(storeDoc);
    assert.equal(storeDoc.annotations?.length, 1);
    assert.equal(getActiveAnnotations(storeDoc).length, 1);
    assert.equal(storeDoc.annotations?.[0].widget_id, "action_button");
    assert.equal(storeDoc.annotations?.[0].note, "Make button wider");
    assert.equal(storeDoc.annotations?.[0].category, "spacing");

    const preview = JSON.parse(buildClientWireframePreviewJson(storeDoc, "iced")) as {
        annotations: { widget_id: string; note: string; category: string }[];
    };
    assert.equal(preview.annotations.length, 1);
    assert.equal(preview.annotations[0].note, "Make button wider");

    const prompt = buildClientAgentFeedbackPrompt(storeDoc, "iced");
    assert.ok(prompt.includes("action_button"));
    assert.ok(prompt.includes("[spacing]"));
    assert.ok(prompt.includes("Make button wider"));
});

test("storyboard screens and transitions survive store serialization roundtrip", () => {
    const starter = createDefaultStarterDocument("ScreenSyncApp", "iced");
    const added = addScreen(starter, "Settings", "/settings");
    const linked = linkWidgetToScreen(added.doc, "home", "action_button", added.screenId, "on_click", "navigate");

    useEditorStore.getState().setRawText(serializeRuxDocument(linked));
    const storeDoc = useEditorStore.getState().document;
    assert.ok(storeDoc);
    assert.equal(storeDoc.screens?.length, 2);
    assert.equal(storeDoc.active_screen, "home");

    const graph = extractStoryboardGraph(storeDoc);
    assert.equal(graph.edges.length, 1);
    assert.equal(graph.edges[0].sourceWidgetId, "action_button");
    assert.equal(graph.edges[0].targetScreenId, added.screenId);
});

test("copyTextWithFallback uses webview clipboard first and falls back to extension IPC", async () => {
    const posted: { readonly type: "COPY_TO_CLIPBOARD"; readonly text: string }[] = [];

    const directResult = await copyTextWithFallback("hello", {
        clipboard: {
            writeText: async (value: string) => {
                assert.equal(value, "hello");
            },
        },
        postMessage: (msg) => posted.push(msg),
    });
    assert.equal(directResult, "webview");
    assert.equal(posted.length, 0);

    const rejectedResult = await copyTextWithFallback("fallback-rejected", {
        clipboard: {
            writeText: async () => {
                throw new Error("Clipboard API blocked in webview");
            },
        },
        postMessage: (msg) => posted.push(msg),
    });
    assert.equal(rejectedResult, "extension");
    assert.deepEqual(posted, [{ type: "COPY_TO_CLIPBOARD", text: "fallback-rejected" }]);

    const unavailableResult = await copyTextWithFallback("fallback-missing", {
        clipboard: null,
        postMessage: (msg) => posted.push(msg),
    });
    assert.equal(unavailableResult, "extension");
    assert.equal(posted.length, 2);
    assert.deepEqual(posted[1], { type: "COPY_TO_CLIPBOARD", text: "fallback-missing" });
});

test("canvas overlay layering keeps smart guides non-interactive and below pins and popovers", () => {
    assert.equal(CANVAS_OVERLAY_POINTER_EVENTS, "none");
    assert.ok(Z_INDEX_CANVAS_CONTENT < Z_INDEX_CANVAS_OVERLAY);
    assert.ok(Z_INDEX_CANVAS_OVERLAY < Z_INDEX_PIN_MARKERS);
    assert.ok(Z_INDEX_PIN_MARKERS < Z_INDEX_PIN_POPOVER);
    assert.ok(Z_INDEX_PIN_POPOVER < Z_INDEX_TOOLBAR);
    assert.ok(Z_INDEX_TOOLBAR < Z_INDEX_TOOLBAR_MENU);
    assert.ok(Z_INDEX_TOOLBAR_MENU < Z_INDEX_MODAL);

    const clampedRightBottom = computeClampedPopoverPosition({
        anchorRect: { x: 760, y: 560, width: 100, height: 40 },
        viewportWidth: 800,
        viewportHeight: 600,
        popoverWidth: 308,
        popoverHeight: 360,
        margin: 10,
    });
    assert.ok(clampedRightBottom.left >= 10);
    assert.ok(clampedRightBottom.left + 308 <= 790);
    assert.ok(clampedRightBottom.top >= 10);
    assert.ok(clampedRightBottom.top + 360 <= 590);

    const clampedTopLeft = computeClampedPopoverPosition({
        anchorRect: { x: -50, y: -40, width: 40, height: 30 },
        viewportWidth: 400,
        viewportHeight: 400,
        popoverWidth: 308,
        popoverHeight: 360,
        margin: 10,
    });
    assert.equal(clampedTopLeft.left, 10);
    assert.equal(clampedTopLeft.top, 10);
});

test("preview flow state hints on single screen and storyboard excludes passive labels and tab_pane", () => {
    const starter = createDefaultStarterDocument("PreviewFlowApp", "iced");
    const tabPane: WidgetNode = {
        id: "demo_tabs",
        widget_type: "tab_pane",
        properties: { tabs: ["Tab 1", "Tab 2"], active_tab: 0 },
        children: [],
    };
    const withTabs = {
        ...starter,
        root: {
            ...starter.root,
            children: [...(starter.root.children ?? []), tabPane],
        },
    };

    const initialGraph = extractStoryboardGraph(withTabs);
    const homeTriggers = initialGraph.triggersByScreen["home"] ?? [];
    assert.deepEqual(
        homeTriggers.map((t) => ({ id: t.widgetId, type: t.widgetType })),
        [{ id: "action_button", type: "button" }]
    );

    const singleState = getPreviewFlowState(withTabs);
    assert.equal(singleState.screenCount, 1);
    assert.equal(singleState.transitionCount, 0);
    assert.ok(singleState.hint && singleState.hint.includes("Storyboard"));

    const added = addScreen(withTabs, "Details", "/details");
    const wired = linkWidgetToScreen(added.doc, "home", "action_button", added.screenId, "on_click", "navigate");
    const wiredState = getPreviewFlowState(wired);
    assert.equal(wiredState.screenCount, 2);
    assert.equal(wiredState.transitionCount, 1);
    assert.equal(wiredState.hint, null);

    useEditorStore.getState().setWorkspaceTab("storyboard");
    useEditorStore.getState().setIsPrototypePreview(true);
    assert.equal(useEditorStore.getState().isPrototypePreview, true);
    useEditorStore.getState().setIsPrototypePreview(false);
    assert.equal(useEditorStore.getState().isPrototypePreview, false);
});

test("button sizing, label preservation, tab_pane flex layout, and flex child drag behavior", () => {
    const starter = createDefaultStarterDocument("LayoutApp", "iced");
    const btn = starter.root.children?.find((c) => c.id === "action_button");
    assert.ok(btn);
    assert.equal(btn.properties?.text, "Get Started");

    const buttonClasses = getButtonClasses();
    assert.ok(buttonClasses.includes("whitespace-nowrap"));
    assert.ok(buttonClasses.includes("min-w-[88px]"));
    assert.ok(buttonClasses.includes("min-h-[36px]"));

    const tabPaneClasses = getContainerClasses("tab_pane");
    assert.ok(tabPaneClasses.includes("flex"));
    assert.ok(tabPaneClasses.includes("flex-col"));
    assert.ok(tabPaneClasses.includes("shrink-0"));

    const rootStyle = computeNodeStyle(starter.root.properties, starter.root.layout, starter.theme, "v_box");
    assert.equal(rootStyle.display, "flex");

    const buttonStyle = computeNodeStyle(btn.properties, btn.layout, starter.theme, "button");
    assert.equal(buttonStyle.display, "inline-flex");
    assert.equal(buttonStyle.flexShrink, 0);

    const movedFlexRoot = applyCanvasDragToRoot(
        starter.root,
        "action_button",
        "move",
        { x: 100, y: 20, width: 42, height: 36 },
        new Map([
            ["welcome_title", { rect: { x: 0, y: 0, width: 200, height: 30 }, parentId: "root" }],
            ["welcome_subtitle", { rect: { x: 0, y: 40, width: 240, height: 24 }, parentId: "root" }],
            ["action_button", { rect: { x: 0, y: 80, width: 120, height: 36 }, parentId: "root" }],
        ])
    );
    const movedBtn = movedFlexRoot.children?.find((c) => c.id === "action_button");
    assert.ok(movedBtn);
    assert.equal(movedBtn.layout?.absolute, undefined);
    assert.equal(movedBtn.layout?.dimensions?.width, undefined);
    assert.equal(movedBtn.properties?.text, "Get Started");

    const resizedFlexRoot = applyCanvasDragToRoot(
        starter.root,
        "action_button",
        "resize",
        { x: 50, y: 80, width: 160, height: 44 }
    );
    const resizedBtn = resizedFlexRoot.children?.find((c) => c.id === "action_button");
    assert.ok(resizedBtn);
    assert.equal(resizedBtn.layout?.absolute, undefined);
    assert.deepEqual(resizedBtn.layout?.dimensions?.width, { type: "fixed", value: 160 });
    assert.deepEqual(resizedBtn.layout?.dimensions?.height, { type: "fixed", value: 44 });
    assert.equal(resizedBtn.properties?.text, "Get Started");

    const anchorRoot: WidgetNode = {
        id: "anchor_root",
        widget_type: "anchor_pane",
        properties: {},
        layout: { container: { type: "anchor" } },
        children: [
            {
                id: "free_btn",
                widget_type: "button",
                properties: { text: "Get Started" },
                layout: { absolute: { x: 10, y: 10 } },
                children: [],
            },
        ],
    };
    const movedAnchorRoot = applyCanvasDragToRoot(
        anchorRoot,
        "free_btn",
        "move",
        { x: 120, y: 240, width: 120, height: 36 }
    );
    const movedAnchorBtn = movedAnchorRoot.children?.[0];
    assert.deepEqual(movedAnchorBtn?.layout?.absolute, { x: 120, y: 240 });
    assert.equal(movedAnchorBtn?.properties?.text, "Get Started");
});
