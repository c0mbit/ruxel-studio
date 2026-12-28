import assert from "node:assert/strict";
import { test } from "node:test";
import {
    computeHoverRedlines,
    computeParentEdgeRedlines,
} from "../src/viewport/snapping.ts";
import { fuzzyMatch, rankFuzzyItems } from "../src/utils/fuzzySearch.ts";
import { isEditableKeyboardTarget } from "../src/hooks/useKeyboardShortcuts.ts";

test("parent edge redlines report exact distances to all four container edges", () => {
    const parent = { x: 0, y: 0, width: 400, height: 300 };
    const child = { x: 50, y: 40, width: 100, height: 60 };
    const redlines = computeParentEdgeRedlines(child, parent);

    assert.equal(redlines.length, 4);
    assert.deepEqual(
        redlines.map((r) => r.distance).sort((a, b) => a - b),
        [40, 50, 200, 250]
    );
});

test("hover redlines compute sibling spacing and alignment guides", () => {
    const parent = { x: 0, y: 0, width: 600, height: 400 };
    const selected = { x: 40, y: 50, width: 100, height: 40 };
    const sibling = { x: 180, y: 50, width: 100, height: 40 };

    const result = computeHoverRedlines(selected, sibling, parent);
    assert.ok(result.distanceIndicators.some((d) => d.distance === 40 && d.orientation === "horizontal"));
    assert.ok(result.guides.some((g) => g.orientation === "horizontal" && g.position === 50));

    const parentHover = computeHoverRedlines(selected, parent, parent);
    assert.equal(parentHover.distanceIndicators.length, 4);
});

test("fuzzy search ranks exact and prefix matches above loose subsequences", () => {
    const items = ["ScrollPane", "Button", "BarChart", "BorderPane", "Tooltip"];
    const ranked = rankFuzzyItems(items, "btn", (s) => s);
    assert.equal(ranked[0]?.item, "Button");

    const exact = fuzzyMatch("tooltip", "Tooltip");
    const sub = fuzzyMatch("tip", "Tooltip");
    assert.ok(exact && sub && exact.score > sub.score);

    assert.equal(fuzzyMatch("xyz", "Button"), null);
});

test("editable target guard blocks quick insert inside inputs", () => {
    assert.equal(
        isEditableKeyboardTarget({ tagName: "INPUT" } as unknown as EventTarget),
        true
    );
    assert.equal(
        isEditableKeyboardTarget({ tagName: "TEXTAREA" } as unknown as EventTarget),
        true
    );
    assert.equal(
        isEditableKeyboardTarget({ tagName: "DIV", isContentEditable: false } as unknown as EventTarget),
        false
    );
});
