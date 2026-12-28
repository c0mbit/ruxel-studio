import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
    isPathContainedInRoots,
    resolveAssetPath,
} from "../dist/editor/AssetResolver.js";
import { DiffPreviewCoordinator } from "../dist/editor/DiffPreviewService.js";
import { buildWebviewCsp } from "../dist/editor/WebviewCsp.js";

const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");

test("manifest commands match extension.ts registered commands 1-to-1", () => {
    const pkg = JSON.parse(
        fs.readFileSync(path.join(repoRoot, "packages", "extension", "package.json"), "utf8")
    );
    const extSrc = fs.readFileSync(
        path.join(repoRoot, "packages", "extension", "src", "extension.ts"),
        "utf8"
    );

    const declared = new Set(pkg.contributes.commands.map((c) => c.command));
    const registered = new Set();
    const re = /registerCommand\(\s*["']([^"']+)["']/g;
    let match;
    while ((match = re.exec(extSrc)) !== null) {
        registered.add(match[1]);
    }

    assert.deepEqual([...declared].sort(), [...registered].sort());
});

test("CSP includes base-uri none, form-action none, nonce scripts, and no unsafe-eval", () => {
    const csp = buildWebviewCsp("vscode-webview://origin", "deadbeef01234567");
    assert.ok(csp.includes("base-uri 'none'"));
    assert.ok(csp.includes("form-action 'none'"));
    assert.ok(csp.includes("script-src 'nonce-deadbeef01234567'"));
    assert.equal(csp.includes("unsafe-eval"), false);
});

test("DiffPreviewCoordinator rejects traversal and unauthorized absolute paths", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-diff-sec-"));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-diff-out-"));
    try {
        const coordinator = new DiffPreviewCoordinator();
        const outsidePath = path.join(outsideDir, "evil.rs");
        coordinator.registerSession({
            previewId: "sec1",
            outputDir: rootDir,
            allowedRoots: [rootDir],
            files: [
                {
                    path: outsidePath,
                    relative_path: "../evil.rs",
                    original_content: "",
                    proposed_content: "pub fn pwn() {}",
                    has_changes: true,
                    unified_diff: "",
                },
            ],
        });
        const res = await coordinator.applySession("sec1");
        assert.equal(res.applied, false);
        assert.equal(fs.existsSync(outsidePath), false);
    } finally {
        fs.rmSync(rootDir, { recursive: true, force: true });
        fs.rmSync(outsideDir, { recursive: true, force: true });
    }
});

test("package versions are consistently 0.8.0", () => {
    const files = [
        "package.json",
        path.join("packages", "shared-types", "package.json"),
        path.join("packages", "extension", "package.json"),
        path.join("packages", "webview", "package.json"),
    ];
    for (const rel of files) {
        const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, rel), "utf8"));
        assert.equal(pkg.version, "0.8.0", `expected ${rel} version to be 0.8.0`);
    }
});

test("isPathContainedInRoots handles Windows verbatim prefixes and mixed separators", () => {
    if (process.platform === "win32") {
        const root = "C:\\Users\\dev\\project";
        const verbatimRoot = "\\\\?\\C:\\Users\\dev\\project";
        const mixedTarget = "C:/Users/dev/project\\src/theme.rs";
        assert.equal(isPathContainedInRoots(mixedTarget, [verbatimRoot]), true);
        assert.equal(isPathContainedInRoots("\\\\?\\C:\\Users\\dev\\project\\router.rs", [root]), true);
        assert.equal(isPathContainedInRoots("\\\\?\\C:\\Users\\dev\\other\\evil.rs", [root]), false);
    } else {
        const root = "/tmp/ruxel-proj";
        assert.equal(isPathContainedInRoots("/tmp/ruxel-proj/theme.rs", [root]), true);
        assert.equal(isPathContainedInRoots("/tmp/ruxel-other/evil.rs", [root]), false);
    }
});

test("resolveAssetPath allows vscode-resource, vscode-cdn, raster data URIs and blocks XSS URIs", async () => {
    const opts = {
        baseDir: os.tmpdir(),
        workspaceRoots: [os.tmpdir()],
        toWebviewUri: (p) => `vscode-webview-resource://auth${p}`,
    };
    const allowed = [
        "vscode-resource://authority/logo.png",
        "vscode-webview-resource://authority/logo.png",
        "https://file+.vscode-resource.vscode-cdn.net/path/logo.png",
        "data:image/png;base64,iVBORw0KGgo=",
    ];
    for (const uri of allowed) {
        const res = await resolveAssetPath(uri, opts);
        assert.equal(res.exists, true, `expected allowed URI: ${uri}`);
        assert.equal(res.webviewUri, uri);
    }
    const blocked = [
        "data:text/html,<script>alert(1)</script>",
        "data:image/svg+xml;base64,PHN2Zz4=",
        "javascript:alert(1)",
    ];
    for (const uri of blocked) {
        const res = await resolveAssetPath(uri, opts);
        assert.equal(res.exists, false, `expected blocked URI: ${uri}`);
        assert.equal(res.webviewUri, "");
    }
});

test("extension .vscodeignore packages only bundle outputs and ignores CHECKPOINT and maps", () => {
    const ignore = fs.readFileSync(
        path.join(repoRoot, "packages", "extension", ".vscodeignore"),
        "utf8"
    );
    const lines = ignore.split(/\r?\n/).map((l) => l.trim());
    assert.ok(lines.includes("CHECKPOINT*.md"));
    assert.ok(lines.includes("!dist/extension.js"));
    assert.ok(lines.includes("!webview-dist/**"));
    assert.equal(lines.includes("!dist/**"), false);
});
