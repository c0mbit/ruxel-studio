import assert from "node:assert/strict";
import { test } from "node:test";
import {
    PALETTE_CATEGORIES,
    createDefaultWidgetNode,
    getWidgetTypeIcon,
    getWidgetTypeLabel,
    isContainerWidget,
} from "../src/utils/widgetFactory.ts";

test("tooltip widget is registered as a container with defaults and palette entry", () => {
    assert.equal(isContainerWidget("tooltip"), true);
    assert.equal(getWidgetTypeLabel("tooltip"), "Tooltip");
    assert.ok(getWidgetTypeIcon("tooltip").length > 0);
    assert.ok(
        PALETTE_CATEGORIES.some((cat) => cat.types.includes("tooltip"))
    );

    const node = createDefaultWidgetNode("tooltip", new Set());
    assert.equal(node.widget_type, "tooltip");
    assert.equal(node.properties?.tooltip_text, "Helpful tooltip");
    assert.equal(node.properties?.tooltip_position, "top");
});
