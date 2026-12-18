import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
    createBlankCanvasDocument,
    createDefaultStarterDocument,
    parseRuxDocumentWithError,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { resolveBinary } from "../dist/daemon/BinaryResolver.js";
import { AsyncEditQueue } from "../dist/editor/EditQueue.js";

test("A1: Full create, mutate, save, close, and reopen round-trip is lossless on disk", () => {
    const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-stab-roundtrip-")));
    const ruxPath = path.join(tmpDir, "main.rux");

    try {
        const starter = createDefaultStarterDocument("main.rux", "egui");
        const modified = {
            ...starter,
            theme: {
                ...starter.theme,
                active_scheme: "light",
            },
            root: {
                ...starter.root,
                children: [
                    ...(starter.root.children ?? []),
                    {
                        id: "custom_cta",
                        widget_type: "button",
                        properties: {
                            text: "Launch App",
                            background_color: "theme:primary",
                            text_color: "theme:on_primary",
                        },
                        events: {
                            on_click: {
                                handler_name: "on_launch_clicked",
                            },
                        },
                        animations: [
                            {
                                name: "pulse_cta",
                                trigger: "on_mount",
                                duration_ms: 400,
                                easing: "ease_out",
                                keyframes: [
                                    { offset: 0, properties: { opacity: 0.5 } },
                                    { offset: 1, properties: { opacity: 1.0 } },
                                ],
                            },
                        ],
                    },
                ],
            },
        };

        const serialized = serializeRuxDocument(modified);
        fs.writeFileSync(ruxPath, serialized, "utf-8");

        const reloadedRaw = fs.readFileSync(ruxPath, "utf-8");
        const parsed = parseRuxDocumentWithError(reloadedRaw);
        assert.equal(parsed.status, "loaded");
        assert.equal(parsed.parseError, undefined);
        assert.ok(parsed.document !== null);
        assert.equal(parsed.document.theme.active_scheme, "light");
        assert.equal(parsed.document.metadata.target_frameworks?.[0], "egui");

        const savedBtn = parsed.document.root.children?.find((c) => c.id === "custom_cta");
        assert.ok(savedBtn);
        assert.equal(savedBtn.properties.text, "Launch App");
        assert.equal(savedBtn.events?.on_click?.handler_name, "on_launch_clicked");
        assert.equal(savedBtn.animations?.[0]?.name, "pulse_cta");
        assert.equal(reloadedRaw.includes('"_order"'), false);

        const blank = createBlankCanvasDocument("blank.rux", "slint");
        const blankParsed = parseRuxDocumentWithError(serializeRuxDocument(blank));
        assert.equal(blankParsed.status, "loaded");
        assert.equal(blankParsed.document?.root.id, "root");
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test("A5: parseRuxDocumentWithError separates empty documents from malformed JSON", () => {
    assert.deepEqual(parseRuxDocumentWithError(""), {
        document: null,
        status: "empty",
    });
    assert.deepEqual(parseRuxDocumentWithError("  \r\n\t "), {
        document: null,
        status: "empty",
    });

    const malformed = parseRuxDocumentWithError("{ broken json ");
    assert.equal(malformed.status, "syntax_error");
    assert.equal(malformed.document, null);
    assert.ok(typeof malformed.parseError === "string" && malformed.parseError.length > 0);
});

test("A1: AsyncEditQueue executes concurrent edits sequentially without dropping writes", async () => {
    const queue = new AsyncEditQueue();
    const order = [];

    const p1 = queue.enqueue(async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push("edit-1");
        return 1;
    });
    const p2 = queue.enqueue(async () => {
        order.push("edit-2");
        return 2;
    });
    const p3 = queue.enqueue(async () => {
        order.push("edit-3");
        return 3;
    });

    const results = await Promise.all([p1, p2, p3]);
    assert.deepEqual(results, [1, 2, 3]);
    assert.deepEqual(order, ["edit-1", "edit-2", "edit-3"]);
});

test("A3: resolveBinary finds bundled rux-daemon in both trusted and untrusted workspaces", () => {
    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-bin-resolve-")));
    const extDir = path.join(tmpRoot, "extension");
    const archKey = `${process.platform}-${process.arch === "ia32" ? "x86" : process.arch}`;
    const binName = process.platform === "win32" ? "rux-daemon.exe" : "rux-daemon";
    const bundledBin = path.join(extDir, "bin", archKey, binName);
    const chmodCalls = [];

    try {
        fs.mkdirSync(path.dirname(bundledBin), { recursive: true });
        fs.writeFileSync(bundledBin, "");

        const untrustedResolved = resolveBinary("rux-daemon", {
            extensionPath: extDir,
            workspaceFolders: [path.join(tmpRoot, "workspace")],
            platform: process.platform,
            arch: process.arch,
            isTrusted: false,
            chmodRunner: (p, mode) => chmodCalls.push({ p, mode }),
        });
        assert.equal(untrustedResolved, bundledBin);

        const trustedResolved = resolveBinary("rux-daemon", {
            extensionPath: extDir,
            workspaceFolders: [path.join(tmpRoot, "workspace")],
            platform: process.platform,
            arch: process.arch,
            isTrusted: true,
            chmodRunner: (p, mode) => chmodCalls.push({ p, mode }),
        });
        assert.equal(trustedResolved, bundledBin);
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});
