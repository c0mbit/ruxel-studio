import assert from "node:assert/strict";
import { test } from "node:test";
import { createDefaultStarterDocument, type WidgetNode } from "@ruxel/shared-types";
import {
    addScreen,
    deleteScreen,
    extractStoryboardGraph,
    linkWidgetToScreen,
    resolveTransitionTarget,
    setActiveScreen,
    unlinkWidgetTransition,
} from "../src/utils/storyboard.ts";

test("storyboard manages screens, transitions, active screen root sync, and resolution", () => {
    const base = createDefaultStarterDocument("FlowApp", "iced");
    const added = addScreen(base, "Settings", "/settings");
    let doc = added.doc;
    const settingsId = added.screenId;

    assert.equal(doc.screens?.length, 2);
    assert.equal(doc.active_screen, "home");

    const homeButtonId = findFirstWidgetId(doc.root, "button") ?? doc.root.id;
    doc = linkWidgetToScreen(doc, "home", homeButtonId, settingsId, "on_click", "push");

    const graph = extractStoryboardGraph(doc);
    assert.equal(graph.screens.length, 2);
    assert.equal(graph.edges.length, 1);
    assert.equal(graph.edges[0].sourceScreenId, "home");
    assert.equal(graph.edges[0].targetScreenId, settingsId);
    assert.equal(graph.edges[0].mode, "push");

    const triggerNode = findNodeByIdLocal(doc.root, homeButtonId);
    assert.ok(triggerNode);
    const resolved = resolveTransitionTarget(doc, triggerNode);
    assert.ok(resolved && resolved !== "pop");
    assert.equal(resolved.id, settingsId);

    doc = setActiveScreen(doc, settingsId);
    assert.equal(doc.active_screen, settingsId);
    assert.equal(doc.root.id, `${settingsId}_root`);

    const backButton = findNodeByIdLocal(doc.root, `${settingsId}_back_btn`);
    assert.ok(backButton);
    assert.equal(resolveTransitionTarget(doc, backButton), "pop");

    doc = unlinkWidgetTransition(doc, "home", homeButtonId, "on_click");
    assert.equal(extractStoryboardGraph(doc).edges.length, 0);

    doc = deleteScreen(doc, settingsId);
    assert.equal(doc.screens?.length, 1);
    assert.equal(doc.active_screen, "home");
});

function findFirstWidgetId(node: WidgetNode, widgetType: string): string | null {
    if (node.widget_type === widgetType) return node.id;
    for (const child of node.children ?? []) {
        const found = findFirstWidgetId(child, widgetType);
        if (found) return found;
    }
    return null;
}

function findNodeByIdLocal(node: WidgetNode, id: string): WidgetNode | null {
    if (node.id === id) return node;
    for (const child of node.children ?? []) {
        const found = findNodeByIdLocal(child, id);
        if (found) return found;
    }
    return null;
}
