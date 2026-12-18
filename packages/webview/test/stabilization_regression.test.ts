import test from "node:test";
import assert from "node:assert/strict";
import {
    createBlankCanvasDocument,
    createDefaultStarterDocument,
    parseRuxDocumentWithError,
    serializeRuxDocument,
    type ExtensionToWebviewMessage,
} from "@ruxel/shared-types";
import {
    dispatchIncomingExtensionMessage,
    isAllowedExtensionMessageSource,
    isValidExtensionMessage,
    resetReadyHandshakeState,
    startReadyHandshake,
} from "../src/hooks/useExtensionIpc.ts";
import {
    isEditableKeyboardTarget,
    matchPhysicalKeyCode,
} from "../src/hooks/useKeyboardShortcuts.ts";
import {
    CRDT_ORIGIN_INIT,
    CRDT_ORIGIN_LOCAL,
    CrdtDocumentBridge,
} from "../src/crdt/crdtBridge.ts";
import { useEditorStore } from "../src/state/editorStore.ts";
import { resolveColorToken } from "../src/utils/themeTokens.ts";
import { safeParseJson } from "../src/utils/treeTraversal.ts";
import { computeSelectionBadgePosition } from "../src/viewport/CanvasOverlay.tsx";
import { calculateProportionalScale } from "../src/state/viewportStore.ts";
import { createDefaultWidgetNode } from "../src/utils/widgetFactory.ts";

test("A1/A3: isAllowedExtensionMessageSource uses untrusted child-iframe denylist and allows VS Code synthetic MessageEvents", () => {
    const fakeParent = {} as unknown as Window;
    const fakeWindow = { parent: fakeParent } as unknown as Window & typeof globalThis;
    const fakePort = {} as unknown as MessagePort;
    const fakeChildIframeWindow = {} as unknown as Window;
    const fakeDocument = {
        querySelectorAll: (selector: string) =>
            selector === "iframe"
                ? ([{ contentWindow: fakeChildIframeWindow }] as unknown as NodeListOf<HTMLIFrameElement>)
                : ([] as unknown as NodeListOf<HTMLIFrameElement>),
    };

    assert.equal(isAllowedExtensionMessageSource(null, fakeDocument), true);
    assert.equal(isAllowedExtensionMessageSource(fakeWindow, fakeDocument), true);
    assert.equal(isAllowedExtensionMessageSource(fakeParent, fakeDocument), true);
    assert.equal(isAllowedExtensionMessageSource(fakePort, fakeDocument), true);
    assert.equal(isAllowedExtensionMessageSource(fakeChildIframeWindow, fakeDocument), false);

    assert.equal(isValidExtensionMessage(null), false);
    assert.equal(isValidExtensionMessage({}), false);
    assert.equal(isValidExtensionMessage({ type: "UNKNOWN_HOSTILE_MESSAGE" }), false);
    assert.equal(isValidExtensionMessage({ type: "DAEMON_STATUS", status: "connected" }), true);

    const starter = createDefaultStarterDocument("SyntheticInit.rux", "iced");
    const raw = serializeRuxDocument(starter);
    useEditorStore.setState({
        document: null,
        rawText: "",
        documentStatus: "loading",
        ipcConnectionTimedOut: true,
        daemonStatus: "disconnected",
    });

    const syntheticInit = new MessageEvent("message", {
        data: {
            type: "DOCUMENT_INIT",
            uri: "file:///SyntheticInit.rux",
            document: starter,
            rawText: raw,
            isDirty: false,
            isReadOnly: false,
            documentStatus: "loaded",
            collaborationEnabled: false,
            defaultFramework: "iced",
        } satisfies ExtensionToWebviewMessage,
        origin: "",
        source: null,
    });
    dispatchIncomingExtensionMessage(syntheticInit);

    const stateAfterInit = useEditorStore.getState();
    assert.equal(stateAfterInit.documentStatus, "loaded");
    assert.equal(stateAfterInit.ipcConnectionTimedOut, false);
    assert.ok(stateAfterInit.document !== null);

    const syntheticDaemon = new MessageEvent("message", {
        data: {
            type: "DAEMON_STATUS",
            status: "connected",
        } satisfies ExtensionToWebviewMessage,
        origin: "",
        source: null,
    });
    dispatchIncomingExtensionMessage(syntheticDaemon);
    assert.equal(useEditorStore.getState().daemonStatus, "connected");
});

test("A1/A3: startReadyHandshake retries until maxRetries on timeout and stops immediately on DOCUMENT_INIT", async () => {
    resetReadyHandshakeState();
    useEditorStore.setState({
        document: null,
        documentStatus: "loading",
        ipcConnectionTimedOut: false,
    });

    const sentTimeoutMessages: string[] = [];
    let timedOut = false;
    const stopTimeout = startReadyHandshake({
        postMessage: (msg) => sentTimeoutMessages.push(msg.type),
        intervalMs: 15,
        maxRetries: 3,
        isLoaded: () => false,
        onTimeout: () => {
            timedOut = true;
            useEditorStore.getState().setIpcConnectionTimedOut(true);
        },
    });

    await new Promise((resolve) => setTimeout(resolve, 110));
    stopTimeout();
    assert.equal(timedOut, true);
    assert.equal(useEditorStore.getState().ipcConnectionTimedOut, true);
    assert.equal(sentTimeoutMessages.length, 4);
    assert.ok(sentTimeoutMessages.every((t) => t === "READY"));

    resetReadyHandshakeState();
    const sentSuccessMessages: string[] = [];
    let successTimedOut = false;
    useEditorStore.setState({
        document: null,
        documentStatus: "loading",
        ipcConnectionTimedOut: false,
    });

    const stopSuccess = startReadyHandshake({
        postMessage: (msg) => sentSuccessMessages.push(msg.type),
        intervalMs: 25,
        maxRetries: 5,
        onTimeout: () => {
            successTimedOut = true;
        },
    });

    const starter = createDefaultStarterDocument("Recovered.rux", "egui");
    dispatchIncomingExtensionMessage(
        new MessageEvent("message", {
            data: {
                type: "DOCUMENT_INIT",
                uri: "file:///Recovered.rux",
                document: starter,
                rawText: serializeRuxDocument(starter),
                isDirty: false,
                isReadOnly: false,
                documentStatus: "loaded",
            } satisfies ExtensionToWebviewMessage,
            origin: "",
            source: null,
        })
    );

    await new Promise((resolve) => setTimeout(resolve, 90));
    stopSuccess();
    assert.equal(successTimedOut, false);
    assert.equal(sentSuccessMessages.length, 1);
    assert.equal(useEditorStore.getState().documentStatus, "loaded");
});

test("A1/Part B: IPC dispatch updates SAVE_COMPLETE, CONFIG_UPDATE, and ignores stale AI requestId", () => {
    const starter = createDefaultStarterDocument("main.rux", "iced");
    const raw = serializeRuxDocument(starter);
    useEditorStore.getState().setInitialDocument(raw, starter, true, false, {
        documentStatus: "loaded",
        parseError: null,
        collaborationEnabled: false,
        defaultFramework: "iced",
    });
    assert.equal(useEditorStore.getState().isDirty, true);

    const saveMsg = {
        source: null,
        data: {
            type: "SAVE_COMPLETE",
            success: true,
        } satisfies ExtensionToWebviewMessage,
    } as unknown as MessageEvent<ExtensionToWebviewMessage>;
    dispatchIncomingExtensionMessage(saveMsg);
    assert.equal(useEditorStore.getState().isDirty, false);

    const cfgMsg = {
        source: null,
        data: {
            type: "CONFIG_UPDATE",
            collaborationEnabled: true,
            defaultFramework: "dioxus",
        } satisfies ExtensionToWebviewMessage,
    } as MessageEvent<ExtensionToWebviewMessage>;
    dispatchIncomingExtensionMessage(cfgMsg);
    assert.equal(useEditorStore.getState().collaborationEnabled, true);
    assert.equal(useEditorStore.getState().defaultFramework, "dioxus");

    useEditorStore.getState().setAiGenerationState({
        isLoading: true,
        requestId: "req_current",
        error: null,
        lastResult: null,
    });
    const staleAiMsg = {
        source: null,
        data: {
            type: "AI_UI_GENERATION_RESULT",
            requestId: "req_old",
            success: true,
            mode: "insert",
            summary: "stale",
        } satisfies ExtensionToWebviewMessage,
    } as MessageEvent<ExtensionToWebviewMessage>;
    dispatchIncomingExtensionMessage(staleAiMsg);
    assert.equal(useEditorStore.getState().aiGenerationState.isLoading, true);
    assert.equal(useEditorStore.getState().aiGenerationState.lastResult, null);
});

test("A2: Physical e.code shortcuts work on non-Latin layouts and skip editable elements", () => {
    assert.equal(matchPhysicalKeyCode({ code: "KeyZ", key: "я" }, "KeyZ", "z"), true);
    assert.equal(matchPhysicalKeyCode({ code: "KeyY", key: "н" }, "KeyY", "y"), true);
    assert.equal(matchPhysicalKeyCode({ code: "KeyS", key: "ы" }, "KeyS", "s"), true);
    assert.equal(matchPhysicalKeyCode({ code: "KeyD", key: "в" }, "KeyD", "d"), true);
    assert.equal(matchPhysicalKeyCode({ code: "KeyC", key: "с" }, "KeyC", "c"), true);
    assert.equal(matchPhysicalKeyCode({ code: "KeyV", key: "м" }, "KeyV", "v"), true);
    assert.equal(matchPhysicalKeyCode({ code: "KeyA", key: "z" }, "KeyZ", "z"), false);

    assert.equal(isEditableKeyboardTarget({ tagName: "INPUT" } as unknown as EventTarget), true);
    assert.equal(isEditableKeyboardTarget({ tagName: "TEXTAREA" } as unknown as EventTarget), true);
    assert.equal(isEditableKeyboardTarget({ tagName: "SELECT" } as unknown as EventTarget), true);
    assert.equal(isEditableKeyboardTarget({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget), true);
    assert.equal(isEditableKeyboardTarget({ tagName: "DIV", isContentEditable: false } as unknown as EventTarget), false);
});

test("A2: CrdtDocumentBridge preserves schema_version, version, and i18n across undo and redo", () => {
    const starter = createDefaultStarterDocument("LocaleApp", "slint");
    const docWithI18n = {
        ...starter,
        schema_version: "1.0.0",
        version: "0.2.0",
        i18n: {
            default_locale: "en-US",
            locales: {
                "en-US": { welcome_title: "Hello" },
                "cs-CZ": { welcome_title: "Ahoj" },
            },
        },
    };

    const bridge = new CrdtDocumentBridge();
    bridge.syncFromLocalDocument(docWithI18n, CRDT_ORIGIN_INIT);

    bridge.syncFromLocalDocument(
        {
            ...docWithI18n,
            window: { ...docWithI18n.window, title: "Mutated Title" },
        },
        CRDT_ORIGIN_LOCAL
    );
    const mutated = bridge.toRuxDocument();
    assert.ok(mutated !== null);
    assert.equal(mutated.window.title, "Mutated Title");
    assert.equal(mutated.schema_version, "1.0.0");
    assert.equal(mutated.version, "0.2.0");
    assert.equal(mutated.i18n?.locales["cs-CZ"]?.welcome_title, "Ahoj");

    const undoManager = bridge.getUndoManager();
    assert.equal(undoManager.canUndo(), true);
    undoManager.undo();
    const undone = bridge.toRuxDocument();
    assert.ok(undone !== null);
    assert.equal(undone.window.title, docWithI18n.window.title);
    assert.equal(undone.i18n?.locales["en-US"]?.welcome_title, "Hello");

    assert.equal(undoManager.canRedo(), true);
    undoManager.redo();
    assert.equal(bridge.toRuxDocument()?.window.title, "Mutated Title");

    useEditorStore.getState().setAiGenerationState({
        isLoading: false,
        requestId: "req_keep",
        error: null,
        lastResult: null,
    });
    useEditorStore.getState().setWasmPreviewUrl("http://127.0.0.1:41234/preview");
    useEditorStore.getState().resetAnimationPlayback();
    assert.equal(useEditorStore.getState().aiGenerationState.requestId, "req_keep");
    assert.equal(useEditorStore.getState().wasmPreviewUrl, "http://127.0.0.1:41234/preview");
});

test("A4: Starter and Blank templates bind to semantic theme tokens across Light and Dark schemes", () => {
    const starter = createDefaultStarterDocument("ThemeStarter", "iced");
    const blank = createBlankCanvasDocument("BlankCanvas", "egui");

    assert.equal(starter.root.properties.background_color, "theme:background");
    assert.equal(blank.root.properties.background_color, "theme:background");
    assert.equal(starter.root.children?.[0]?.properties.text_color, "theme:text");
    assert.equal(starter.root.children?.[1]?.properties.text_color, "theme:text_muted");
    assert.equal(starter.root.children?.[2]?.properties.background_color, "theme:primary");
    assert.equal(starter.root.children?.[2]?.properties.text_color, "theme:on_primary");

    const darkBg = resolveColorToken("theme:background", starter.theme);
    const darkMuted = resolveColorToken("theme:text_muted", starter.theme);
    const lightTheme = { ...starter.theme, active_scheme: "light" as const };
    const lightBg = resolveColorToken("theme:background", lightTheme);
    const lightText = resolveColorToken("theme:text", lightTheme);

    assert.notEqual(lightBg, darkBg);
    assert.notEqual(lightBg, lightText);
    assert.equal(darkMuted, starter.theme.color_palettes.dark.on_surface_variant);
});

test("A5: Empty file classification is separated from invalid JSON syntax errors", () => {
    const emptyRes = parseRuxDocumentWithError("");
    assert.equal(emptyRes.status, "empty");
    assert.equal(emptyRes.document, null);
    assert.equal(emptyRes.parseError, undefined);

    const wsRes = parseRuxDocumentWithError("   \n\t  ");
    assert.equal(wsRes.status, "empty");

    const errRes = parseRuxDocumentWithError("{ \"root\": ");
    assert.equal(errRes.status, "syntax_error");
    assert.equal(errRes.document, null);
    assert.ok(typeof errRes.parseError === "string" && errRes.parseError.length > 0);

    const validJson = serializeRuxDocument(createDefaultStarterDocument("OkApp", "dioxus"));
    const okRes = parseRuxDocumentWithError(validJson);
    assert.equal(okRes.status, "loaded");
    assert.ok(okRes.document !== null);

    const emptySafe = safeParseJson("");
    assert.equal(emptySafe.document, null);
    assert.equal(emptySafe.error, null);
});

test("A6/Part B: Selection badge stays clear of window titlebar, Auto-Fit scales 1200x800, and grid defaults are valid GridTrack arrays", () => {
    const badgePos = computeSelectionBadgePosition({
        screenRect: { x: 40, y: 52, width: 1200, height: 768 },
        windowScreenRect: { x: 40, y: 20, width: 1200, height: 800 },
        nodeId: "root",
        rootId: "root",
        zoom: 1,
        hasDecorations: true,
        hasRulers: true,
    });
    assert.equal(badgePos.placement, "inside-top-left");
    assert.ok(badgePos.y >= 56);

    const autoFitScale = calculateProportionalScale(900, 600, 1200, 800);
    assert.ok(autoFitScale < 1.0 && autoFitScale > 0.5);

    const existing = new Set<string>(["root"]);
    const gridNode = createDefaultWidgetNode("grid", existing);
    const container = gridNode.layout?.container;
    assert.equal(container?.type, "grid");
    if (container?.type === "grid") {
        assert.ok(Array.isArray(container.columns));
        assert.ok(Array.isArray(container.rows));
        assert.equal(container.row_gap, 8);
        assert.equal(container.column_gap, 8);
    }

    const imageNode = createDefaultWidgetNode("image", existing);
    assert.equal(imageNode.widget_type, "image");
});
