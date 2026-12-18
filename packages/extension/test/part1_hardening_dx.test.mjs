import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import test from "node:test";
import path from "node:path";
import { resolveBinary } from "../dist/daemon/BinaryResolver.js";
import { buildWebviewCsp, extractPortFromUrl, extractWebSocketOrigin } from "../dist/editor/WebviewCsp.js";
import { AsyncEditQueue } from "../dist/editor/EditQueue.js";
import {
    extractNodeHandlerNames,
    findNodeLineInRustCode,
    findNodeLineInRuxText,
} from "../dist/editor/CodeJumpResolver.js";
import { extractRustBindingsFromSource } from "../dist/editor/BindingCompletionParser.js";
import {
    extractConciseCargoError,
    findCargoProjectRoot,
    HotReloadController,
} from "../dist/editor/HotReloadManager.js";
import { ActiveEditorTracker } from "../dist/editor/ActiveEditorTracker.js";

const mockFsRoot = path.resolve(os.tmpdir(), "ruxel-part1-mock-root");

test("CRIT-01: untrusted workspace blocks workspace, custom, and target binaries when bundled binary is absent", () => {
    const extPath = path.join(mockFsRoot, "ext", "ruxel");
    const wsPath = path.join(mockFsRoot, "untrusted-repo");
    const envTargetDir = path.join(mockFsRoot, "custom-target");
    const wsBin = path.join(wsPath, "target", "release", "rux-daemon.exe");
    const customBin = path.join(wsPath, "malicious", "rux-daemon.exe");
    const envBin = path.join(envTargetDir, "release", "rux-daemon.exe");

    const resolved = resolveBinary("rux-daemon", {
        platform: "win32",
        arch: "x64",
        extensionPath: extPath,
        workspaceFolders: [wsPath],
        customConfigPath: customBin,
        envTargetDir,
        isTrusted: false,
        fileChecker: (p) => p === wsBin || p === customBin || p === envBin,
    });

    assert.equal(resolved, null);
});

test("CRIT-01: untrusted workspace allows bundled binary inside extensionPath/bin", () => {
    const extPath = path.join(mockFsRoot, "ext", "ruxel");
    const wsPath = path.join(mockFsRoot, "untrusted-repo");
    const bundledBin = path.join(extPath, "bin", "win32-x64", "rux-daemon.exe");
    const wsBin = path.join(wsPath, "target", "release", "rux-daemon.exe");

    const resolved = resolveBinary("rux-daemon", {
        platform: "win32",
        arch: "x64",
        extensionPath: extPath,
        workspaceFolders: [wsPath],
        isTrusted: false,
        fileChecker: (p) => p === bundledBin || p === wsBin,
    });

    assert.equal(resolved, bundledBin);
});

test("CRIT-01: trusted workspace prioritizes bundled binary over workspace target/release", () => {
    const extPath = path.join(mockFsRoot, "opt", "ext", "ruxel");
    const wsPath = path.join(mockFsRoot, "home", "dev", "ruxel");
    const bundledBin = path.join(extPath, "bin", "linux-x64", "rux-daemon");
    const wsBin = path.join(wsPath, "target", "release", "rux-daemon");

    const resolved = resolveBinary("rux-daemon", {
        platform: "linux",
        arch: "x64",
        extensionPath: extPath,
        workspaceFolders: [wsPath],
        isTrusted: true,
        fileChecker: (p) => p === bundledBin || p === wsBin,
    });

    assert.equal(resolved, bundledBin);
});

test("MED-03: buildWebviewCsp restricts connect-src and frame-src to cspSource and explicit local hosts/ports", () => {
    const csp = buildWebviewCsp("vscode-webview://123", "nonceXYZ", {
        syncServerUrl: "ws://127.0.0.1:4545/ws",
        previewPorts: [9123],
    });

    const directives = Object.fromEntries(
        csp
            .split(";")
            .map((part) => part.trim())
            .filter(Boolean)
            .map((part) => {
                const spaceIdx = part.indexOf(" ");
                return [part.slice(0, spaceIdx), part.slice(spaceIdx + 1)];
            })
    );

    assert.equal(extractPortFromUrl("ws://127.0.0.1:4545/ws"), 4545);
    assert.ok(directives["connect-src"]);
    assert.equal(/\s(ws:|wss:|http:|https:)(\s|$)/.test(directives["connect-src"]), false);
    assert.ok(directives["connect-src"].includes("ws://127.0.0.1:*"));
    assert.ok(directives["connect-src"].includes("http://localhost:*"));

    assert.ok(directives["frame-src"]);
    assert.equal(directives["frame-src"].includes(":*"), false);
    assert.ok(directives["frame-src"].includes("http://127.0.0.1:4545"));
    assert.ok(directives["frame-src"].includes("http://localhost:9123"));
});

test("CRIT-02: AsyncEditQueue serializes overlapping async edits strictly FIFO and recovers after errors", async () => {
    const queue = new AsyncEditQueue();
    const events = [];

    const p1 = queue.enqueue(async () => {
        events.push("start-1");
        await new Promise((r) => setTimeout(r, 30));
        events.push("end-1");
        return 1;
    });

    const p2 = queue.enqueue(async () => {
        events.push("start-2");
        throw new Error("boom");
    });

    const p3 = queue.enqueue(async () => {
        events.push("start-3");
        await new Promise((r) => setTimeout(r, 5));
        events.push("end-3");
        return 3;
    });

    assert.equal(await p1, 1);
    await assert.rejects(p2, /boom/);
    assert.equal(await p3, 3);
    assert.deepEqual(events, ["start-1", "end-1", "start-2", "start-3", "end-3"]);
});

test("DX-1: CodeJumpResolver locates widget lines in .rux JSON and generated Rust source", () => {
    const ruxText = [
        "{",
        '  "root": {',
        '    "id": "root",',
        '    "children": [',
        '      {',
        '        "id": "submit_btn",',
        '        "widget_type": "button"',
        "      }",
        "    ]",
        "  }",
        "}",
    ].join("\n");

    const ruxLoc = findNodeLineInRuxText(ruxText, "submit_btn");
    assert.ok(ruxLoc);
    assert.equal(ruxLoc.line, 5);

    const rustUi = [
        "pub struct WidgetIds;",
        "impl WidgetIds {",
        '    pub const ROOT: &\'static str = "root";',
        '    pub const SUBMIT_BTN: &\'static str = "submit_btn";',
        "}",
    ].join("\n");

    const rustLoc = findNodeLineInRustCode(rustUi, "submit_btn", ["on_submit_click"]);
    assert.ok(rustLoc);
    assert.equal(rustLoc.line, 3);

    const controllerRust = [
        "impl Controller {",
        "    pub fn on_submit_click(&mut self) {",
        "    }",
        "}",
    ].join("\n");

    const handlerLoc = findNodeLineInRustCode(controllerRust, "submit_btn", ["on_submit_click"]);
    assert.ok(handlerLoc);
    assert.equal(handlerLoc.line, 1);

    const doc = {
        metadata: { schema_version: "1.0.0", app_name: "Test", app_version: "0.1.0", target_frameworks: ["iced"] },
        window: {
            title: "T",
            initial_width: 800,
            initial_height: 600,
            resizable: true,
            scale_mode: "logical",
            transparent: false,
            decorations: true,
            always_on_top: false,
            fullscreen: false,
        },
        assets: { fonts: [], icons: [], images: [] },
        theme: {},
        root: {
            id: "root",
            widget_type: "v_box",
            properties: {},
            children: [
                {
                    id: "submit_btn",
                    widget_type: "button",
                    properties: {},
                    events: {
                        on_click: { handler_name: "on_submit_click" },
                        custom_events: {
                            long_press: { handler_name: "on_submit_hold" },
                        },
                    },
                },
            ],
        },
    };
    assert.deepEqual(extractNodeHandlerNames(doc, "submit_btn"), [
        "on_submit_click",
        "on_submit_hold",
    ]);
});

test("DX-2: extractRustBindingsFromSource parses struct fields and impl methods with namespace prefix", () => {
    const rustSource = `
        pub struct AppState {
            pub username: String,
            pub is_loading: bool,
            pub counter: i32,
        }

        impl AppState {
            pub fn full_name(&self) -> String {
                self.username.clone()
            }

            pub fn reset(&mut self) {}
        }
    `;

    const all = extractRustBindingsFromSource(rustSource, "app_state.");
    const insertTexts = all.map((item) => item.insertText);
    assert.ok(insertTexts.includes("app_state.username"));
    assert.ok(insertTexts.includes("app_state.is_loading"));
    assert.ok(insertTexts.includes("app_state.counter"));
    assert.ok(insertTexts.includes("app_state.full_name()"));
    assert.ok(insertTexts.includes("app_state.reset()"));

    const selfFiltered = extractRustBindingsFromSource(rustSource, "self.user");
    assert.equal(selfFiltered.length, 1);
    assert.equal(selfFiltered[0].insertText, "self.username");
    assert.equal(selfFiltered[0].source, "fallback");
});

test("DX-3: HotReloadController enforces workspace trust, debounces .rs changes, and cleans up processes", async () => {
    const statuses = [];
    let trusted = false;
    let watcherClosed = false;
    let killCount = 0;
    let spawnCount = 0;
    let watcherCallback = null;
    const activeProcListeners = [];

    const createMockController = () =>
        new HotReloadController({
            isTrusted: () => trusted,
            findCargoRoot: (dir) => dir,
            debounceMs: 25,
            watchDirectory: (_dir, onFileChange) => {
                watcherClosed = false;
                watcherCallback = onFileChange;
                return {
                    close: () => {
                        watcherClosed = true;
                    },
                };
            },
            spawnProcess: () => {
                spawnCount += 1;
                const listeners = {
                    stdout: [],
                    stderr: [],
                    exit: [],
                    error: [],
                };
                activeProcListeners.push(listeners);
                return {
                    stdout: { on: (_ev, fn) => listeners.stdout.push(fn) },
                    stderr: { on: (_ev, fn) => listeners.stderr.push(fn) },
                    on: (ev, fn) => {
                        listeners[ev].push(fn);
                    },
                    kill: () => {
                        killCount += 1;
                    },
                };
            },
            onStatusChange: (payload) => statuses.push(payload),
        });

    const controller = createMockController();
    const projectDir = path.join(mockFsRoot, "proj");

    controller.toggle(true, projectDir, "check");
    assert.equal(statuses.at(-1).status, "error");
    assert.equal(statuses.at(-1).enabled, false);
    assert.equal(spawnCount, 0);

    trusted = true;
    controller.toggle(true, projectDir, "check");
    assert.equal(spawnCount, 1);
    assert.equal(statuses.at(-1).status, "compiling");

    for (const fn of activeProcListeners[0].exit) {
        fn(0, null);
    }
    assert.equal(statuses.at(-1).status, "running");

    watcherCallback(path.join("target", "debug", "out.rs"));
    watcherCallback("notes.md");
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(spawnCount, 1);

    watcherCallback(path.join("src", "ui_generated.rs"));
    watcherCallback("src/controller.rs");
    await new Promise((r) => setTimeout(r, 55));
    assert.equal(spawnCount, 2);

    for (const fn of activeProcListeners[1].stderr) {
        fn(Buffer.from("error[E0425]: cannot find value `x` in this scope\n"));
    }
    for (const fn of activeProcListeners[1].exit) {
        fn(101, null);
    }
    assert.equal(statuses.at(-1).status, "error");
    assert.ok(statuses.at(-1).errorOutput.includes("E0425"));

    watcherCallback("src/controller.rs");
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(spawnCount, 3);

    controller.toggle(false, projectDir);
    assert.equal(watcherClosed, true);
    assert.ok(killCount >= 1);
    assert.equal(statuses.at(-1).status, "idle");
    assert.equal(statuses.at(-1).enabled, false);

    controller.dispose();
});

test("DX-3: findCargoProjectRoot walks parent directories and extracts concise errors", () => {
    const rootDir = path.resolve(mockFsRoot, "workspace", "app");
    const nestedDir = path.resolve(rootDir, "ui", "screens");
    const manifest = path.join(rootDir, "Cargo.toml");

    assert.equal(
        findCargoProjectRoot(nestedDir, (p) => p === manifest),
        rootDir
    );
    assert.equal(
        findCargoProjectRoot(nestedDir, () => false),
        null
    );

    const tempRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-cargo-walk-")));
    try {
        const realAppDir = path.join(tempRoot, "crate-root");
        const realScreensDir = path.join(realAppDir, "src", "views");
        fs.mkdirSync(realScreensDir, { recursive: true });
        fs.writeFileSync(path.join(realAppDir, "Cargo.toml"), "[package]\nname = \"demo\"\n", "utf-8");
        assert.equal(findCargoProjectRoot(realScreensDir), realAppDir);
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }

    const parsed = extractConciseCargoError("Compiling app v0.1.0\nerror[E0308]: mismatched types");
    assert.equal(parsed.summary, "error[E0308]: mismatched types");
});

test("HIGH-05: ActiveEditorTracker tracks active custom editor across view state transitions and fallback lookup", () => {
    const tracker = new ActiveEditorTracker();
    const mgrA = { id: "a.rux" };
    const mgrB = { id: "b.rux" };

    tracker.register("file:///a.rux", mgrA, true);
    tracker.register("file:///b.rux", mgrB, false);
    assert.equal(tracker.getActive(), mgrA);
    assert.equal(tracker.resolveCommandTarget("file:///b.rux"), mgrA);

    tracker.setActiveState(mgrB, true);
    assert.equal(tracker.getActive(), mgrB);
    assert.equal(tracker.resolveCommandTarget("file:///a.rux"), mgrB);

    tracker.setActiveState(mgrB, false);
    assert.equal(tracker.getActive(), undefined);
    assert.equal(tracker.resolveCommandTarget("file:///a.rux"), mgrA);

    tracker.setActiveState(mgrB, true);
    tracker.unregister("file:///b.rux", mgrB);
    assert.equal(tracker.getActive(), undefined);
    assert.equal(tracker.getByKey("file:///b.rux"), undefined);
});

test("CHECK-2: CSP admits the exact dynamic WASM preview port and remote sync origin without wildcard frame ports", () => {
    const csp = buildWebviewCsp("vscode-webview://abc", "n0nce", {
        syncServerUrl: "wss://sync.example.com:8443/ws",
        previewPorts: [51234],
    });
    const directives = Object.fromEntries(
        csp.split(";").map((p) => p.trim()).filter(Boolean).map((p) => {
            const i = p.indexOf(" ");
            return [p.slice(0, i), p.slice(i + 1)];
        })
    );
    assert.ok(directives["frame-src"].includes("http://127.0.0.1:51234"));
    assert.ok(directives["frame-src"].includes("http://localhost:51234"));
    assert.equal(directives["frame-src"].includes(":*"), false);
    assert.ok(directives["frame-src"].includes("http://127.0.0.1:4040"));
    assert.ok(directives["connect-src"].includes("wss://sync.example.com:8443"));
    assert.equal(/\s(ws:|wss:|http:|https:)(\s|$)/.test(directives["connect-src"]), false);
    assert.equal(extractWebSocketOrigin("http://x.test"), null);
});
