import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { DiffPreviewCoordinator } = require("../dist/editor/DiffPreviewService.js");

test("DiffPreviewCoordinator registers, discards without touching disk, and applies on confirm", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-diff-coord-"));
    try {
        const targetPath = path.join(tmpDir, "ui_generated.rs");
        fs.writeFileSync(targetPath, "fn view() { text(\"Old\") }\n", "utf-8");

        const coordinator = new DiffPreviewCoordinator();
        const session = coordinator.registerSession({
            previewId: "p1",
            outputDir: tmpDir,
            targetFramework: "iced",
            allowedRoots: [tmpDir],
            files: [
                {
                    path: targetPath,
                    relative_path: "ui_generated.rs",
                    original_content: "fn view() { text(\"Old\") }\n",
                    proposed_content: "fn view() { text(\"New\") }\n",
                    has_changes: true,
                    unified_diff: "-Old\n+New\n",
                },
                {
                    path: path.join(tmpDir, "unchanged.rs"),
                    relative_path: "unchanged.rs",
                    original_content: "same",
                    proposed_content: "same",
                    has_changes: false,
                    unified_diff: "",
                },
            ],
        });

        assert.equal(session.files.length, 1);
        assert.equal(coordinator.discardSession("p1"), true);
        assert.equal(fs.readFileSync(targetPath, "utf-8"), "fn view() { text(\"Old\") }\n");
        assert.equal(coordinator.getSession("p1"), undefined);

        coordinator.registerSession({
            previewId: "p2",
            outputDir: tmpDir,
            targetFramework: "iced",
            allowedRoots: [tmpDir],
            files: [
                {
                    path: targetPath,
                    relative_path: "ui_generated.rs",
                    original_content: "fn view() { text(\"Old\") }\n",
                    proposed_content: "fn view() { text(\"Applied\") }\n",
                    has_changes: true,
                    unified_diff: "-Old\n+Applied\n",
                },
            ],
        });

        const applyResult = await coordinator.applySession("p2");
        assert.equal(applyResult.applied, true);
        assert.deepEqual(applyResult.writtenPaths, [path.resolve(targetPath)]);
        assert.equal(fs.readFileSync(targetPath, "utf-8"), "fn view() { text(\"Applied\") }\n");
        assert.equal(coordinator.getSession("p2"), undefined);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test("DiffPreviewCoordinator blocks writes outside allowedRoots", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-diff-sec-"));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-diff-out-"));
    try {
        const outsidePath = path.join(outsideDir, "evil.rs");
        const coordinator = new DiffPreviewCoordinator();
        coordinator.registerSession({
            previewId: "p_sec",
            outputDir: tmpDir,
            allowedRoots: [tmpDir],
            files: [
                {
                    path: outsidePath,
                    relative_path: "evil.rs",
                    original_content: "",
                    proposed_content: "pwned",
                    has_changes: true,
                    unified_diff: "+pwned",
                },
            ],
        });
        const res = await coordinator.applySession("p_sec");
        assert.equal(res.applied, false);
        assert.equal(fs.existsSync(outsidePath), false);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        fs.rmSync(outsideDir, { recursive: true, force: true });
    }
});

test("DiffPreviewCoordinator aborts without overwriting externally modified files", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-diff-conflict-"));
    try {
        const targetPath = path.join(tmpDir, "ui_generated.rs");
        fs.writeFileSync(targetPath, "fn view() { text(\"External Edit\") }\n", "utf-8");

        const coordinator = new DiffPreviewCoordinator();
        coordinator.registerSession({
            previewId: "p_conflict",
            outputDir: tmpDir,
            allowedRoots: [tmpDir],
            files: [
                {
                    path: targetPath,
                    relative_path: "ui_generated.rs",
                    original_content: "fn view() { text(\"Original\") }\n",
                    proposed_content: "fn view() { text(\"Proposed\") }\n",
                    has_changes: true,
                    unified_diff: "-Original\n+Proposed\n",
                },
            ],
        });

        const res = await coordinator.applySession("p_conflict");
        assert.equal(res.applied, false);
        assert.match(res.error ?? "", /External modification detected/);
        assert.equal(
            fs.readFileSync(targetPath, "utf-8"),
            "fn view() { text(\"External Edit\") }\n"
        );
        assert.equal(coordinator.getSession("p_conflict"), undefined);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
