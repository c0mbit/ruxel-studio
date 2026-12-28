import assert from "node:assert/strict";
import { test } from "node:test";
import { createDefaultStarterDocument } from "@ruxel/shared-types";
import {
    addCanvasAnnotation,
    buildClientWireframePreviewJson,
    getActiveAnnotations,
    getWidgetAnnotations,
    removeCanvasAnnotation,
    toggleAnnotationResolved,
    updateCanvasAnnotation,
} from "../src/utils/agentExport.ts";

test("agent wireframe export includes design tokens, hierarchy, and annotations", () => {
    const baseDoc = createDefaultStarterDocument("Showcase", "iced");
    const withPin = addCanvasAnnotation(
        baseDoc,
        baseDoc.root.id,
        "Unify container padding to md token",
        "spacing"
    );

    const jsonText = buildClientWireframePreviewJson(withPin, "iced");
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;

    assert.equal(parsed.schema, "ruxel.agent_wireframe.v1");
    assert.equal(parsed.app_name, "Showcase");
    assert.equal(parsed.target_framework, "iced");
    assert.ok(parsed.design_tokens);
    assert.ok(parsed.hierarchy);
    assert.ok(Array.isArray(parsed.annotations));
    assert.equal((parsed.annotations as unknown[]).length, 1);
});

test("canvas annotation CRUD preserves other document fields", () => {
    const baseDoc = createDefaultStarterDocument("PinsApp", "egui");
    let doc = addCanvasAnnotation(baseDoc, baseDoc.root.id, "First note", "layout");
    doc = addCanvasAnnotation(doc, baseDoc.root.id, "Second note", "copy");

    assert.equal(getActiveAnnotations(doc).length, 2);
    assert.equal(getWidgetAnnotations(doc, baseDoc.root.id).length, 2);

    const firstId = doc.annotations![0].id;
    doc = updateCanvasAnnotation(doc, firstId, { note: "Updated note", category: "token" });
    assert.equal(doc.annotations![0].note, "Updated note");
    assert.equal(doc.annotations![0].category, "token");

    doc = toggleAnnotationResolved(doc, firstId);
    assert.equal(getActiveAnnotations(doc).length, 1);
    assert.equal(doc.annotations![0].resolved, true);

    doc = removeCanvasAnnotation(doc, firstId);
    assert.equal(doc.annotations!.length, 1);
    assert.equal(doc.root.id, baseDoc.root.id);
});
