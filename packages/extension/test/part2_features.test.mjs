import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeThemeFileValidated } from "../dist/editor/ThemeExporter.js";
import {
    AiUiGeneratorService,
    extractJsonFromLlmOutput,
    normalizeWidgetNode,
} from "../dist/editor/AiUiGeneratorService.js";
import {
    checkWasmCompileTrust,
    exportWasmWebBundleValidated,
    extractLocalhostPreviewPort,
    isLocalPreviewUrlSafe,
    shouldRefreshWebviewCspForUrl,
} from "../dist/editor/WasmPreviewCoordinator.js";
import { buildWebviewCsp } from "../dist/editor/WebviewCsp.js";

test("Phase 1: writeThemeFileValidated enforces workspace containment", async () => {
    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-theme-test-")));
    const workspace = path.join(tmpRoot, "workspace");
    const outside = path.join(tmpRoot, "workspace_sibling");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });

    try {
        const okRes = await writeThemeFileValidated(
            path.join(workspace, "src"),
            [workspace],
            "theme.rs",
            "pub const THEME: () = ();"
        );
        assert.equal(okRes.success, true);
        assert.ok(okRes.filePath?.endsWith(path.join("src", "theme.rs")));
        assert.equal(fs.readFileSync(okRes.filePath, "utf-8"), "pub const THEME: () = ();");

        const rejected = await writeThemeFileValidated(
            outside,
            [workspace],
            "theme.rs",
            "evil"
        );
        assert.equal(rejected.success, false);
        assert.ok(rejected.error?.includes("outside authorized workspace root"));
        assert.equal(fs.existsSync(path.join(outside, "theme.rs")), false);
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});

test("Phase 4: extractJsonFromLlmOutput and normalizeWidgetNode sanitize AI JSON", () => {
    const raw = `Here is your layout:\n\`\`\`json\n{"id": "123_bad", "widget_type": "unknown_widget", "_order": 4, "children": [{"id": "btn", "widget_type": "button", "properties": {"text": "Go"}}, {"id": "btn", "widget_type": "label", "properties": {"text": "Dup"}}]}\n\`\`\`\nEnjoy!`;
    const extracted = extractJsonFromLlmOutput(raw);
    const parsed = JSON.parse(extracted);
    const normalized = normalizeWidgetNode(parsed);

    assert.equal(normalized.widget_type, "v_box");
    assert.ok(!("_order" in normalized));
    assert.ok(!normalized.id.startsWith("123"));
    assert.equal(normalized.children?.length, 2);
    assert.equal(normalized.children?.[0].id, "btn");
    assert.notEqual(normalized.children?.[1].id, "btn");
});

test("Phase 4: AiUiGeneratorService enforces SecretStorage, redacts secrets, and supports local/cloud providers", async () => {
    const captured = [];
    const secretMap = new Map([
        ["ruxel.ai.apiKey.gemini", "super-secret-gemini-key-999"],
        ["ruxel.ai.apiKey.anthropic", "sk-ant-secret-key"],
    ]);

    let activeConfig = {
        provider: "gemini",
        endpoint: "",
        model: "gemini-3.5-flash-lite",
    };

    const service = new AiUiGeneratorService({
        getConfig: () => activeConfig,
        secrets: {
            get: async (key) => secretMap.get(key),
        },
        fetchFn: async (url, init) => {
            captured.push({ url, init });
            if (activeConfig.provider === "gemini") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        candidates: [
                            {
                                content: {
                                    parts: [
                                        {
                                            text: JSON.stringify({
                                                id: "ai_card",
                                                widget_type: "v_box",
                                                children: [
                                                    {
                                                        id: "title_lbl",
                                                        widget_type: "label",
                                                        properties: { text: "Generated" },
                                                    },
                                                ],
                                            }),
                                        },
                                    ],
                                },
                            },
                        ],
                    }),
                    text: async () => "",
                };
            }
            if (activeConfig.provider === "openai") {
                return {
                    ok: false,
                    status: 401,
                    json: async () => ({}),
                    text: async () => "Unauthorized",
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    choices: [
                        {
                            message: {
                                content: JSON.stringify({
                                    metadata: { app_name: "LocalApp" },
                                    window: { title: "Local", initial_width: 800, initial_height: 600 },
                                    root: { id: "root", widget_type: "v_box", children: [] },
                                }),
                            },
                        },
                    ],
                }),
                text: async () => "",
            };
        },
    });

    const geminiRes = await service.generate({
        requestId: "req_1",
        prompt: "Build card",
        mode: "insert",
        targetParentId: "root",
        targetFramework: "iced",
    });
    assert.equal(geminiRes.success, true);
    assert.equal(geminiRes.widgetNode?.id, "ai_card");
    assert.equal(captured[0].url.includes("super-secret-gemini-key-999"), false);
    assert.equal(captured[0].init.headers["x-goog-api-key"], "super-secret-gemini-key-999");

    activeConfig = { provider: "openai", endpoint: "", model: "gpt-4o-mini" };
    const missingKeyRes = await service.generate({
        requestId: "req_2",
        prompt: "Build card",
        mode: "insert",
    });
    assert.equal(missingKeyRes.success, false);
    assert.ok(missingKeyRes.error?.includes("SecretStorage"));

    secretMap.set("ruxel.ai.apiKey.anthropic", "sk-ant-leak-test-secret");
    activeConfig = { provider: "anthropic", endpoint: "", model: "claude-3-5-sonnet-latest" };
    const failingService = new AiUiGeneratorService({
        getConfig: () => activeConfig,
        secrets: { get: async (k) => secretMap.get(k) },
        fetchFn: async () => {
            throw new Error("Network failure with sk-ant-leak-test-secret in trace");
        },
    });
    const errRes = await failingService.generate({
        requestId: "req_3",
        prompt: "Build form",
        mode: "insert",
    });
    assert.equal(errRes.success, false);
    assert.equal(errRes.error?.includes("sk-ant-leak-test-secret"), false);
    assert.ok(errRes.error?.includes("[REDACTED]"));

    activeConfig = {
        provider: "local",
        endpoint: "http://127.0.0.1:11434/v1/chat/completions",
        model: "llama3.2",
    };
    const localRes = await service.generate({
        requestId: "req_4",
        prompt: "Replace canvas",
        mode: "replace",
    });
    assert.equal(localRes.success, true);
    assert.equal(localRes.document?.metadata.app_name, "LocalApp");
});

test("Phase 5: WasmPreviewCoordinator enforces trust, detects dynamic CSP ports, and validates bundle export", async () => {
    const untrusted = checkWasmCompileTrust(false);
    assert.equal(untrusted.allowed, false);
    assert.ok(untrusted.error?.includes("Restricted Mode"));
    assert.equal(checkWasmCompileTrust(true).allowed, true);

    assert.equal(extractLocalhostPreviewPort("http://127.0.0.1:54321/preview"), 54321);
    assert.equal(extractLocalhostPreviewPort("http://localhost:59876/preview"), 59876);
    assert.equal(extractLocalhostPreviewPort("https://evil.example.com:54321/preview"), null);
    assert.equal(isLocalPreviewUrlSafe("https://evil.example.com/preview"), false);

    const allowedPorts = new Set();
    const firstCheck = shouldRefreshWebviewCspForUrl("http://127.0.0.1:54321/preview", allowedPorts);
    assert.equal(firstCheck.needsRefresh, true);
    assert.equal(firstCheck.port, 54321);

    allowedPorts.add(54321);
    const secondCheck = shouldRefreshWebviewCspForUrl("http://127.0.0.1:54321/preview", allowedPorts);
    assert.equal(secondCheck.needsRefresh, false);

    const restartCheck = shouldRefreshWebviewCspForUrl("http://127.0.0.1:59876/preview", allowedPorts);
    assert.equal(restartCheck.needsRefresh, true);
    assert.equal(restartCheck.port, 59876);
    allowedPorts.add(59876);

    const csp = buildWebviewCsp("vscode-webview://panel", "nonce123", {
        previewPorts: Array.from(allowedPorts),
    });
    const frameSrcDirective = csp.split(";").find((d) => d.trim().startsWith("frame-src")) ?? "";
    assert.ok(frameSrcDirective.includes("http://127.0.0.1:59876"));
    assert.ok(frameSrcDirective.includes("http://localhost:59876"));
    assert.equal(frameSrcDirective.includes(":*"), false);

    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-wasm-bundle-")));
    const workspace = path.join(tmpRoot, "proj");
    const outside = path.join(tmpRoot, "outside");
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });

    try {
        const wasmBytes = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
        const okExport = await exportWasmWebBundleValidated(
            path.join(workspace, "dist-web"),
            [workspace],
            {
                html: "<html><script src='./wasm_runner.js'></script></html>",
                js: "fetch('./app.wasm');",
                wasmBase64: wasmBytes.toString("base64"),
            }
        );
        assert.equal(okExport.success, true);
        assert.equal(okExport.files?.length, 3);
        assert.equal(
            fs.readFileSync(path.join(workspace, "dist-web", "index.html"), "utf-8").includes("./wasm_runner.js"),
            true
        );

        const badExport = await exportWasmWebBundleValidated(
            outside,
            [workspace],
            { html: "x", js: "y", wasmBase64: "" }
        );
        assert.equal(badExport.success, false);
        assert.ok(badExport.error?.includes("outside authorized workspace root"));
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});
