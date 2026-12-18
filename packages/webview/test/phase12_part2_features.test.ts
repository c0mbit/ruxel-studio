import test from "node:test";
import assert from "node:assert/strict";
import {
    createDefaultStarterDocument,
    parseRuxDocument,
    serializeRuxDocument,
    type AnimationDefinition,
    type RuxDocument,
    type WidgetNode,
} from "@ruxel/shared-types";
import { CrdtDocumentBridge } from "../src/crdt/crdtBridge.ts";
import { useEditorStore } from "../src/state/editorStore.ts";
import { useHistoryStore } from "../src/state/historyStore.ts";
import { DocumentMutationCommand } from "../src/history/types.ts";
import {
    resolveActivePalette,
    resolveColorToken,
    resolveRadiusToken,
    resolveShadowTokenCss,
    resolveSpacingToken,
    resolveTypographyToken,
} from "../src/utils/themeTokens.ts";
import {
    computeBezierWirePath,
    extractInteractionGraph,
    sanitizeRustHandlerName,
    unwireWidgetEvent,
    wireWidgetEvent,
} from "../src/utils/interactionGraph.ts";
import {
    addKeyframeToAnimation,
    deleteKeyframeFromAnimation,
    evaluateAnimationAtTime,
    evaluateEasing,
    evaluateNodeAnimatedStyles,
    interpolateColorHex,
    moveKeyframeInAnimation,
} from "../src/utils/animationEngine.ts";
import { applyAiGenerationToDocument } from "../src/utils/aiCanvasMerge.ts";

test("Phase 1: Theme tokens resolve reactively and round-trip through serialization and CRDT", () => {
    const base = createDefaultStarterDocument("ThemeApp");
    const customDoc: RuxDocument = {
        ...base,
        theme: {
            ...base.theme,
            active_scheme: "light",
            color_palettes: {
                ...base.theme.color_palettes,
                light: {
                    ...base.theme.color_palettes.light,
                    primary: "#123456",
                    outline: "#abcdef",
                },
            },
            spacing: { ...base.theme.spacing, lg: 36 },
            border_radii: { ...base.theme.border_radii, md: 14 },
            shadows: [
                {
                    name: "card_glow",
                    offset_x: 0,
                    offset_y: 8,
                    blur_radius: 24,
                    spread_radius: 2,
                    color: "rgba(0,0,0,0.4)",
                },
            ],
        },
        root: {
            ...base.root,
            properties: {
                ...base.root.properties,
                background_color: "theme:primary",
                border_color: "theme:border",
                spacing_token: "lg",
                radius_token: "md",
                typography_token: "title_medium",
                shadow_ref: "card_glow",
            },
        },
    };

    assert.equal(resolveActivePalette(customDoc.theme)?.primary, "#123456");
    assert.equal(resolveColorToken("theme:primary", customDoc.theme), "#123456");
    assert.equal(resolveColorToken("theme:border", customDoc.theme), "#abcdef");
    assert.equal(resolveSpacingToken("lg", customDoc.theme), 36);
    assert.equal(resolveRadiusToken("md", customDoc.theme), 14);
    assert.equal(resolveTypographyToken("title_medium", customDoc.theme)?.font_size, 16);
    assert.equal(
        resolveShadowTokenCss("card_glow", customDoc.theme),
        "0px 8px 24px 2px rgba(0,0,0,0.4)"
    );

    const serialized = serializeRuxDocument(customDoc);
    const reparsed = parseRuxDocument(serialized);
    assert.ok(reparsed);
    assert.equal(reparsed.theme.active_scheme, "light");
    assert.equal(reparsed.theme.shadows[0]?.name, "card_glow");
    assert.equal(reparsed.root.properties?.spacing_token, "lg");

    const bridge = new CrdtDocumentBridge();
    bridge.syncFromLocalDocument(reparsed);
    const crdtOut = bridge.toRuxDocument();
    assert.ok(crdtOut);
    assert.equal(crdtOut.theme.color_palettes.light.primary, "#123456");
    assert.equal(crdtOut.root.properties?.radius_token, "md");
});

test("Phase 2: Interaction graph wires and unwires WidgetNode.events losslessly", () => {
    const doc = createDefaultStarterDocument("InteractionsApp");
    const wiredRoot = wireWidgetEvent(doc.root, "action_button", "on_hover", "HandleHoverState", {
        navigateTo: "Settings",
    });
    const wiredDoc: RuxDocument = { ...doc, root: wiredRoot };

    const graph = extractInteractionGraph(wiredDoc, [
        {
            label: "submit_order",
            insertText: "submit_order",
            kind: "method",
            source: "lsp",
        },
    ]);

    assert.ok(graph.sourceNodes.some((n) => n.id === "action_button"));
    assert.ok(graph.targetHandlers.some((h) => h.handlerName === "submit_order" && h.source === "lsp"));
    assert.ok(
        graph.edges.some(
            (e) =>
                e.sourceNodeId === "action_button" &&
                e.eventKey === "on_hover" &&
                e.targetHandlerName === sanitizeRustHandlerName("HandleHoverState") &&
                e.navigateTo === "Settings"
        )
    );
    assert.ok(
        graph.edges.some(
            (e) =>
                e.sourceNodeId === "action_button" &&
                e.eventKey === "on_click" &&
                e.targetHandlerName === "on_get_started_click"
        )
    );

    const unwiredRoot = unwireWidgetEvent(wiredRoot, "action_button", "on_hover");
    const roundTripped = parseRuxDocument(serializeRuxDocument({ ...doc, root: unwiredRoot }));
    const btn = roundTripped?.root.children?.find((c) => c.id === "action_button");
    assert.equal(btn?.events?.on_hover, undefined);
    assert.equal(btn?.events?.on_click?.handler_name, "on_get_started_click");

    const pathD = computeBezierWirePath(10, 20, 210, 120);
    assert.ok(pathD.startsWith("M 10.0 20.0 C"));
});

test("Phase 3: Animation interpolation, keyframes CRUD, and non-destructive canvas styles", () => {
    assert.equal(evaluateEasing("linear", 0.5), 0.5);
    assert.ok(evaluateEasing("ease_in", 0.5) < 0.5);
    assert.ok(evaluateEasing("ease_out", 0.5) > 0.5);
    assert.equal(evaluateEasing("ease_in_out", 0.5), 0.5);
    assert.equal(evaluateEasing("spring", 1, 220, 14), 1);
    assert.equal(evaluateEasing("bounce", 1), 1);
    assert.equal(interpolateColorHex("#000000", "#ffffff", 0.5), "#808080");

    let anim: AnimationDefinition = {
        id: "fade_slide",
        trigger: "on_mount",
        property: "opacity",
        from_value: 0,
        to_value: 1,
        duration_ms: 1000,
        delay_ms: 100,
        curve: "linear",
        loop_mode: "ping_pong",
    };

    anim = addKeyframeToAnimation(anim, 500, 0.2, "linear");
    assert.equal(anim.keyframes?.length, 3);
    assert.equal(evaluateAnimationAtTime(anim, 50), 0);
    assert.equal(evaluateAnimationAtTime(anim, 600), 0.2);
    assert.equal(evaluateAnimationAtTime(anim, 1100), 1);
    assert.equal(evaluateAnimationAtTime(anim, 1600), 0.2);

    const moved = moveKeyframeInAnimation(anim, anim.keyframes![1].id, 250);
    assert.equal(moved.keyframes?.[1].time_ms, 250);
    const deleted = deleteKeyframeFromAnimation(moved, moved.keyframes![1].id);
    assert.equal(deleted.keyframes?.length, 2);

    const sampleNode: WidgetNode = {
        id: "anim_box",
        widget_type: "button",
        properties: {},
        animations: [
            { ...anim, keyframes: undefined, delay_ms: 0, loop_mode: "once" },
            {
                id: "move_x",
                trigger: "on_mount",
                property: "translation_x",
                from_value: 0,
                to_value: 100,
                duration_ms: 1000,
                curve: "linear",
            },
        ],
    };
    const styles = evaluateNodeAnimatedStyles(sampleNode, 500);
    assert.equal(styles.opacity, 0.5);
    assert.ok(String(styles.transform).includes("translate3d(50.0px, 0.0px, 0)"));
});

test("Phase 4 & 5: AI merge integrates with Undo/Redo and editorStore handles WASM share preview state", () => {
    const initialDoc = createDefaultStarterDocument("AiAndWasmApp");
    useHistoryStore.getState().clear();
    useEditorStore.getState().setInitialDocument(
        serializeRuxDocument(initialDoc),
        initialDoc,
        false,
        false
    );

    const aiNode: WidgetNode = {
        id: "action_button",
        widget_type: "button",
        properties: { text: "AI Button" },
        children: [],
    };

    const mergedDoc = applyAiGenerationToDocument(initialDoc, {
        mode: "insert",
        targetParentId: "welcome_title",
        widgetNode: aiNode,
    });

    const insertedChild = mergedDoc.root.children?.find((c) => c.properties?.text === "AI Button");
    assert.ok(insertedChild);
    assert.notEqual(insertedChild.id, "action_button");

    const cmd = new DocumentMutationCommand(
        "AI Insert",
        initialDoc,
        mergedDoc,
        (docToApply) => {
            useEditorStore.getState().setRawText(serializeRuxDocument(docToApply));
        }
    );
    useHistoryStore.getState().pushCommand(cmd);
    cmd.execute();
    assert.equal(useEditorStore.getState().document?.root.children?.length, 4);

    useHistoryStore.getState().undo();
    assert.equal(useEditorStore.getState().document?.root.children?.length, 3);

    useHistoryStore.getState().redo();
    assert.equal(useEditorStore.getState().document?.root.children?.length, 4);

    useEditorStore.getState().setWasmBuildMeta({
        wasmSizeBytes: 2048,
        buildTimeMs: 420,
        targetFramework: "egui",
        cspRefreshed: true,
    });
    useEditorStore.getState().setWasmPreviewUrl("http://127.0.0.1:59876/preview");
    useEditorStore.getState().setIsNativePreview(true);
    useEditorStore.getState().setWasmBundleExportResult({
        success: true,
        outputDir: "/proj/wasm-bundle",
        files: ["index.html", "wasm_runner.js", "app.wasm"],
    });

    const state = useEditorStore.getState();
    assert.equal(state.isNativePreview, true);
    assert.equal(state.wasmBuildMeta?.cspRefreshed, true);
    assert.equal(state.wasmBundleExportResult?.files?.length, 3);
});
