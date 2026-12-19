import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
    DOCS_URLS,
    type ExtensionToWebviewMessage,
    type WebviewToExtensionMessage,
} from "@ruxel/shared-types";
import {
    KNOWN_EXTENSION_MESSAGE_TYPES,
    dispatchIncomingExtensionMessage,
    isAllowedExtensionMessageSource,
    isValidExtensionMessage,
} from "../src/hooks/useExtensionIpc.ts";
import { useEditorStore } from "../src/state/editorStore.ts";
import { openDocsLink } from "../src/components/DocsLinkButton.tsx";
import {
    CANVAS_TOOLBAR_BREAKPOINTS,
    getCanvasToolbarTier,
} from "../src/viewport/toolbarLayout.ts";

test("Stage 1 IPC accepts SYNC_SERVER_STATUS synthetic MessageEvents and preserves iframe denylist", () => {
    assert.equal(KNOWN_EXTENSION_MESSAGE_TYPES.has("SYNC_SERVER_STATUS"), true);
    assert.equal(
        isValidExtensionMessage({
            type: "SYNC_SERVER_STATUS",
            state: "running",
            url: "ws://127.0.0.1:4040/ws",
            pid: 4242,
        }),
        true
    );

    const fakeChildFrame = {} as unknown as Window;
    const fakeDoc = {
        querySelectorAll: (selector: string) =>
            selector === "iframe"
                ? ([{ contentWindow: fakeChildFrame }] as unknown as NodeListOf<HTMLIFrameElement>)
                : ([] as unknown as NodeListOf<HTMLIFrameElement>),
    };
    assert.equal(isAllowedExtensionMessageSource(null, fakeDoc), true);
    assert.equal(isAllowedExtensionMessageSource(fakeChildFrame, fakeDoc), false);

    useEditorStore.getState().setSyncServerStatus({
        state: "stopped",
        url: "ws://127.0.0.1:4040/ws",
    });

    const msg = new MessageEvent("message", {
        data: {
            type: "SYNC_SERVER_STATUS",
            state: "running",
            url: "ws://127.0.0.1:4040/ws",
            pid: 9876,
        } satisfies ExtensionToWebviewMessage,
        origin: "",
        source: null,
    });
    dispatchIncomingExtensionMessage(msg);

    const updated = useEditorStore.getState().syncServerStatus;
    assert.equal(updated.state, "running");
    assert.equal(updated.url, "ws://127.0.0.1:4040/ws");
    assert.equal(updated.pid, 9876);

    dispatchIncomingExtensionMessage(
        new MessageEvent("message", {
            data: {
                type: "SYNC_SERVER_STATUS",
                state: "error",
                url: "ws://127.0.0.1:4040/ws",
                error: "Port 4040 is already in use",
            } satisfies ExtensionToWebviewMessage,
            origin: "",
            source: null,
        })
    );
    const errored = useEditorStore.getState().syncServerStatus;
    assert.equal(errored.state, "error");
    assert.equal(errored.error, "Port 4040 is already in use");
});

test("openDocsLink dispatches OPEN_DOCS_URL via IPC and never calls window.open", () => {
    const sent: WebviewToExtensionMessage[] = [];
    let windowOpenCalled = false;
    const originalWindow = (globalThis as { window?: unknown }).window;

    (globalThis as { window?: unknown }).window = {
        open: () => {
            windowOpenCalled = true;
            return null;
        },
    };

    try {
        openDocsLink(DOCS_URLS.workflowMultiplayer, (msg) => sent.push(msg));
        assert.equal(windowOpenCalled, false);
        assert.deepEqual(sent, [
            {
                type: "OPEN_DOCS_URL",
                url: DOCS_URLS.workflowMultiplayer,
            },
        ]);
    } finally {
        if (originalWindow === undefined) {
            delete (globalThis as { window?: unknown }).window;
        } else {
            (globalThis as { window?: unknown }).window = originalWindow;
        }
    }
});

test("Responsive canvas toolbar breakpoints and container-query CSS rules prevent wrapping and clipping", () => {
    assert.equal(getCanvasToolbarTier(1440), "wide");
    assert.equal(getCanvasToolbarTier(CANVAS_TOOLBAR_BREAKPOINTS.wideMin), "wide");
    assert.equal(getCanvasToolbarTier(CANVAS_TOOLBAR_BREAKPOINTS.wideMin - 1), "medium");
    assert.equal(getCanvasToolbarTier(820), "medium");
    assert.equal(getCanvasToolbarTier(CANVAS_TOOLBAR_BREAKPOINTS.mediumMin), "medium");
    assert.equal(getCanvasToolbarTier(CANVAS_TOOLBAR_BREAKPOINTS.mediumMin - 1), "narrow");
    assert.equal(getCanvasToolbarTier(560), "narrow");

    const cssPath = path.resolve(process.cwd(), "src", "index.css");
    const css = fs.readFileSync(cssPath, "utf-8");
    assert.ok(css.includes("container-type: inline-size"));
    assert.ok(css.includes("container-name: canvas-toolbar"));
    assert.ok(css.includes("@container canvas-toolbar (max-width: 1079px)"));
    assert.ok(css.includes("@container canvas-toolbar (max-width: 759px)"));
    assert.ok(css.includes("white-space: nowrap"));
    assert.ok(css.includes("flex-shrink: 0"));

    const toolbarPath = path.resolve(process.cwd(), "src", "viewport", "ViewportControlsToolbar.tsx");
    const toolbarSource = fs.readFileSync(toolbarPath, "utf-8");
    const widthInputMatch = toolbarSource.match(/data-testid="custom-width-input"[\s\S]*?\/>/);
    const heightInputMatch = toolbarSource.match(/data-testid="custom-height-input"[\s\S]*?\/>/);
    assert.ok(widthInputMatch, "custom-width-input must exist");
    assert.ok(heightInputMatch, "custom-height-input must exist");
    for (const [label, snippet] of [
        ["custom-width-input", widthInputMatch[0]],
        ["custom-height-input", heightInputMatch[0]],
    ]) {
        assert.ok(snippet.includes("w-16"), `${label} must use w-16`);
        assert.ok(snippet.includes("px-1.5"), `${label} must use px-1.5`);
        assert.ok(snippet.includes("tabular-nums"), `${label} must use tabular-nums`);
        assert.equal(snippet.includes("w-12"), false, `${label} must not use w-12`);
    }
});
