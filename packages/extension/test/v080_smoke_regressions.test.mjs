import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
    createDefaultStarterDocument,
    parseRuxDocument,
    serializeRuxDocument,
} from "@ruxel/shared-types";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");

test("RuxDocumentManager handles COPY_TO_CLIPBOARD via vscode.env.clipboard.writeText", () => {
    const src = fs.readFileSync(
        path.join(repoRoot, "packages", "extension", "src", "editor", "RuxDocumentManager.ts"),
        "utf8"
    );
    assert.ok(src.includes('case "COPY_TO_CLIPBOARD":'));
    assert.ok(src.includes("handleCopyToClipboard"));
    assert.ok(src.includes("vscode.env.clipboard.writeText(text)"));
});

test("stage-release.mjs supports --local and checks Rust release binary freshness", () => {
    const src = fs.readFileSync(path.join(repoRoot, "scripts", "stage-release.mjs"), "utf8");
    assert.ok(src.includes('rawArgs.includes("--local")'));
    assert.ok(src.includes("getLatestRustSourceMtimeMs"));
    assert.ok(src.includes("checkReleaseBinariesFreshness"));
    assert.ok(src.includes("cargo"));
    assert.ok(src.includes("rux-daemon"));
    assert.ok(src.includes("rux-sync-server"));
});

test("shared-types parse and serialize preserve annotations, screens, and active_screen", () => {
    const starter = createDefaultStarterDocument("PersistenceApp", "iced");
    const withData = {
        ...starter,
        annotations: [
            {
                id: "pin_1",
                widget_id: "action_button",
                note: "Increase width",
                category: "layout",
                resolved: false,
            },
        ],
        active_screen: "home",
        screens: [
            {
                id: "home",
                name: "Home",
                route: "/",
                root: starter.root,
            },
            {
                id: "settings",
                name: "Settings",
                route: "/settings",
                root: starter.root,
            },
        ],
    };

    const raw = serializeRuxDocument(withData);
    const parsed = parseRuxDocument(raw);
    assert.ok(parsed);
    assert.equal(parsed.annotations?.length, 1);
    assert.equal(parsed.annotations?.[0].note, "Increase width");
    assert.equal(parsed.active_screen, "home");
    assert.equal(parsed.screens?.length, 2);
});
