import assert from "node:assert/strict";
import { test } from "node:test";
import { createDefaultStarterDocument, type WidgetNode } from "@ruxel/shared-types";
import { isEditableKeyboardTarget } from "../src/hooks/useKeyboardShortcuts.ts";
import { validateWidgetTree } from "../src/utils/schemaValidator.ts";
import { inferDocumentStateFields } from "../src/utils/stateInference.ts";
import {
    extractInteractionGraph,
    wireWidgetEvent,
} from "../src/utils/interactionGraph.ts";

test("keyboard guard suppresses shortcuts inside modal dialogs", () => {
    const mockInsideDialog = {
        tagName: "DIV",
        isContentEditable: false,
        closest: (selector: string) => (selector === "[role='dialog']" ? {} : null),
    } as unknown as EventTarget;
    assert.equal(isEditableKeyboardTarget(mockInsideDialog), true);
});

test("schema validator, state inference, and interaction graph traverse conditional branches", () => {
    const base = createDefaultStarterDocument("BranchAudit", "iced");
    const condNode: WidgetNode = {
        id: "cond_1",
        widget_type: "conditional_node",
        properties: { condition: "state.mode" },
        active_branch: "error",
        events: {},
        bindings: {},
        children: [],
        branches: [
            {
                id: "error",
                label: "Error",
                children: [
                    {
                        id: "branch_btn",
                        widget_type: "button",
                        properties: { text: "Retry" },
                        events: {},
                        bindings: {},
                        children: [],
                    },
                    {
                        id: "branch_input",
                        widget_type: "text_input",
                        properties: { placeholder: "Reason" },
                        events: {},
                        bindings: { value: "retry_reason" },
                        children: [],
                    },
                ],
            },
        ],
    };

    const doc = {
        ...base,
        root: {
            ...base.root,
            children: [condNode],
        },
    };

    const validation = validateWidgetTree(doc.root);
    assert.ok(validation.has("branch_btn"));

    const inferred = inferDocumentStateFields(doc);
    assert.ok(inferred.some((f) => f.name === "retry_reason"));

    const wiredRoot = wireWidgetEvent(doc.root, "branch_btn", "on_click", "on_retry");
    const graph = extractInteractionGraph({ ...doc, root: wiredRoot });
    assert.ok(graph.edges.some((e) => e.sourceNodeId === "branch_btn" && e.targetHandlerName === "on_retry"));
});
