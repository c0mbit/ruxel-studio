import assert from "node:assert/strict";
import test from "node:test";
import { cleanWidgetNodeForSerialization } from "@ruxel/shared-types";
import { createDefaultWidgetNode, collectAllIds } from "../src/utils/widgetFactory";
import { findNodeById, insertChild, removeChild, updateNodeProperty } from "../src/utils/treeTraversal";
import { CrdtDocumentBridge } from "../src/crdt/crdtBridge";

test("Condition Switcher creates multi-branch node, edits active branch, preserves other branches", () => {
    const cond = createDefaultWidgetNode("conditional_node", new Set(["root"]));
    assert.equal(cond.branches?.length, 3);
    assert.equal(cond.active_branch, "loading");

    let root = {
        id: "root",
        widget_type: "v_box" as const,
        properties: {},
        children: [cond],
    };

    const allIds = collectAllIds(root);
    assert.ok(allIds.has(`${cond.id}_loading_lbl`));
    assert.ok(allIds.has(`${cond.id}_error_lbl`));
    assert.ok(allIds.has(`${cond.id}_success_lbl`));

    root = updateNodeProperty(root, cond.id, (n) => ({ ...n, active_branch: "error" }));
    const retryBtn = createDefaultWidgetNode("button", collectAllIds(root));
    root = insertChild(root, cond.id, retryBtn);

    const updatedCond = findNodeById(root, cond.id)!;
    assert.equal(updatedCond.active_branch, "error");
    assert.equal(updatedCond.branches?.find((b) => b.id === "loading")?.children.length, 1);
    assert.equal(updatedCond.branches?.find((b) => b.id === "error")?.children.length, 2);
    assert.equal(updatedCond.branches?.find((b) => b.id === "success")?.children.length, 1);

    assert.ok(findNodeById(root, retryBtn.id));

    root = removeChild(root, retryBtn.id);
    assert.equal(findNodeById(root, retryBtn.id), null);
    assert.equal(findNodeById(root, cond.id)?.branches?.find((b) => b.id === "error")?.children.length, 1);

    const cleaned = cleanWidgetNodeForSerialization(updatedCond);
    assert.equal(cleaned.branches?.length, 3);
    assert.equal(cleaned.active_branch, "error");

    const bridge = new CrdtDocumentBridge();
    bridge.syncFromLocalDocument({
        schema_version: "1.0.0",
        version: "0.1.0",
        metadata: { schema_version: "1.0.0", app_name: "Test", app_version: "0.1.0", target_frameworks: ["iced"] },
        window: { title: "T", initial_width: 800, initial_height: 600, resizable: true, scale_mode: "logical", transparent: false, decorations: true, always_on_top: false, fullscreen: false },
        assets: { fonts: [], icons: [], images: [] },
        theme: {} as never,
        root,
    });
    const roundtripped = bridge.toRuxDocument();
    const rtCond = roundtripped ? findNodeById(roundtripped.root, cond.id) : null;
    assert.equal(rtCond?.branches?.length, 3);
    assert.equal(rtCond?.active_branch, "error");
});
