import assert from "node:assert/strict";
import { test } from "node:test";
import { createDefaultStarterDocument } from "@ruxel/shared-types";
import {
    createPrefabInstanceNode,
    deletePrefab,
    listPrefabs,
    sanitizePrefabName,
    saveSelectionAsPrefab,
} from "../src/utils/prefabs.ts";
import { collectAllIds } from "../src/utils/widgetFactory.ts";

test("prefab helpers save subtree, replace with instance, list, instantiate, and delete", () => {
    const base = createDefaultStarterDocument("PrefabApp", "iced");
    const firstChild = base.root.children?.[0];
    assert.ok(firstChild);

    assert.equal(sanitizePrefabName("user profile card"), "UserProfileCard");
    assert.equal(sanitizePrefabName("123badge"), "Prefab123badge");

    const saved = saveSelectionAsPrefab(base, firstChild.id, "hero header", {
        description: "Reusable hero section",
        replaceWithInstance: true,
    });

    assert.equal(saved.prefabName, "HeroHeader");
    assert.ok(saved.instanceId);
    assert.equal(listPrefabs(saved.doc).length, 1);
    assert.equal(saved.doc.components?.HeroHeader.description, "Reusable hero section");
    assert.equal(saved.doc.root.children?.[0].widget_type, "custom_component");
    assert.equal(saved.doc.root.children?.[0].properties?.custom_type, "HeroHeader");

    const ids = collectAllIds(saved.doc.root);
    const secondInstance = createPrefabInstanceNode("HeroHeader", ids);
    assert.equal(secondInstance.widget_type, "custom_component");
    assert.notEqual(secondInstance.id, saved.instanceId);

    const afterDelete = deletePrefab(saved.doc, "HeroHeader");
    assert.equal(listPrefabs(afterDelete).length, 0);
});
