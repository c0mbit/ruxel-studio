import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
    DOCS_BASE_URL,
    DOCS_URLS,
    isAllowedDocsUrl,
} from "@ruxel/shared-types";
import { SyncServerManager } from "../dist/daemon/SyncServerManager.js";
import { buildWebviewCsp } from "../dist/editor/WebviewCsp.js";

function createFakeChild(pid) {
    const emitter = new EventEmitter();
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    emitter.stdout = stdout;
    emitter.stderr = stderr;
    emitter.pid = pid;
    emitter.killed = false;
    emitter.exitCode = null;
    emitter.signalCode = null;
    emitter.kill = (signal) => {
        emitter.killed = true;
        emitter.signalCode = signal ?? "SIGTERM";
        return true;
    };
    return emitter;
}

test("DOCS_URLS entries are canonical, clean, and accepted by isAllowedDocsUrl", () => {
    const entries = Object.entries(DOCS_URLS);
    assert.ok(entries.length >= 28);

    for (const [key, url] of entries) {
        assert.ok(
            url.startsWith(`${DOCS_BASE_URL}/`),
            `Expected ${key} (${url}) to start with ${DOCS_BASE_URL}/`
        );
        assert.equal(isAllowedDocsUrl(url), true, `Expected ${key} to pass isAllowedDocsUrl`);
        assert.equal(/\s/.test(url), false, `Expected ${key} to have no whitespace`);
        const withoutProtocol = url.slice("https://".length);
        assert.equal(
            withoutProtocol.includes("//"),
            false,
            `Expected ${key} to have no double slashes in path`
        );
    }

    assert.equal(isAllowedDocsUrl(DOCS_BASE_URL), true);
    assert.equal(isAllowedDocsUrl("javascript:alert(1)"), false);
    assert.equal(isAllowedDocsUrl("file:///etc/passwd"), false);
    assert.equal(isAllowedDocsUrl("http://c0mbit.github.io/ruxel-studio/"), false);
    assert.equal(isAllowedDocsUrl("https://evil.example.com/ruxel-studio/"), false);
    assert.equal(isAllowedDocsUrl("https://c0mbit.github.io/other-repo/"), false);
    assert.equal(isAllowedDocsUrl("https://c0mbit.github.io/ruxel-studio-evil/"), false);
    assert.equal(isAllowedDocsUrl("https://c0mbit.github.io/ruxel-studio/../other/"), false);
    assert.equal(isAllowedDocsUrl("https://user:pass@c0mbit.github.io/ruxel-studio/"), false);
    assert.equal(isAllowedDocsUrl("https://c0mbit.github.io/ruxel-studio//double"), false);
    assert.equal(isAllowedDocsUrl(""), false);
});

test("SyncServerManager resolves bundled binary safely across trusted and untrusted workspaces", () => {
    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-sync-bin-")));
    const extDir = path.join(tmpRoot, "extension");
    const wsDir = path.join(tmpRoot, "workspace");
    const archKey = `${process.platform}-${process.arch === "ia32" ? "x86" : process.arch}`;
    const binName = process.platform === "win32" ? "rux-sync-server.exe" : "rux-sync-server";
    const bundledBin = path.join(extDir, "bin", archKey, binName);
    const wsBin = path.join(wsDir, "target", "release", binName);

    try {
        fs.mkdirSync(path.dirname(bundledBin), { recursive: true });
        fs.mkdirSync(path.dirname(wsBin), { recursive: true });
        fs.writeFileSync(bundledBin, "");
        fs.writeFileSync(wsBin, "");

        const untrustedManager = new SyncServerManager({
            extensionPath: extDir,
            getIsTrusted: () => false,
            getWorkspaceFolders: () => [wsDir],
            getCustomBinaryPath: () => wsBin,
        });
        assert.equal(untrustedManager.resolveBinaryPath(), bundledBin);

        const trustedManager = new SyncServerManager({
            extensionPath: extDir,
            getIsTrusted: () => true,
            getWorkspaceFolders: () => [wsDir],
        });
        assert.equal(trustedManager.resolveBinaryPath(), bundledBin);
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});

test("SyncServerManager rejects start() in untrusted workspace without spawning", async () => {
    let spawnCount = 0;
    const logs = [];
    const manager = new SyncServerManager({
        extensionPath: path.resolve(os.tmpdir(), "ruxel-untrusted-ext"),
        getIsTrusted: () => false,
        log: (msg) => logs.push(msg),
        spawnFn: () => {
            spawnCount += 1;
            return createFakeChild(1001);
        },
        probePortFn: async () => false,
    });

    const status = await manager.start();
    assert.equal(status.state, "error");
    assert.ok(status.error?.includes("Restricted Mode"));
    assert.equal(spawnCount, 0);
    assert.ok(logs.some((line) => line.includes("Restricted Mode")));
    manager.dispose();
});

test("SyncServerManager deduplicates concurrent start calls, protects against stale exits, and disposes cleanly", async () => {
    const children = [];
    const transitions = [];
    let portReady = false;
    const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ruxel-sync-life-")));
    const fakeBin = path.join(tmpRoot, "rux-sync-server");

    try {
        fs.writeFileSync(fakeBin, "");

        const manager = new SyncServerManager({
            extensionPath: tmpRoot,
            port: 4040,
            probeIntervalMs: 10,
            readyTimeoutMs: 500,
            getIsTrusted: () => true,
            resolveBinaryFn: () => fakeBin,
            probePortFn: async () => portReady,
            probeHealthFn: async () => false,
            spawnFn: () => {
                const child = createFakeChild(2000 + children.length);
                children.push(child);
                setTimeout(() => {
                    portReady = true;
                }, 25);
                return child;
            },
        });

        manager.onDidChangeStatus((status) => transitions.push(status.state));

        const [first, second] = await Promise.all([manager.start(), manager.start()]);
        assert.equal(children.length, 1);
        assert.equal(first.state, "running");
        assert.equal(second.state, "running");
        assert.equal(first.pid, 2000);
        assert.deepEqual(transitions, ["starting", "running"]);

        const stopped = manager.stop();
        assert.equal(stopped.state, "stopped");
        assert.equal(children[0].killed, true);

        portReady = false;
        const restarted = await manager.start();
        assert.equal(children.length, 2);
        assert.equal(restarted.state, "running");
        assert.equal(restarted.pid, 2001);

        children[0].emit("error", new Error("stale crash"));
        children[0].emit("exit", 1, null);
        assert.equal(manager.getStatus().state, "running");
        assert.equal(manager.getStatus().pid, 2001);

        const countBeforeDispose = transitions.length;
        manager.dispose();
        assert.equal(children[1].killed, true);
        assert.equal(manager.getStatus().state, "stopped");
        assert.equal(transitions.length, countBeforeDispose);
    } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});

test("SyncServerManager adopts healthy existing rux-sync-server and flags non-ruxel port conflicts", async () => {
    let spawnCount = 0;
    const healthyManager = new SyncServerManager({
        extensionPath: path.resolve(os.tmpdir(), "ruxel-existing-ext"),
        getIsTrusted: () => true,
        probePortFn: async () => true,
        probeHealthFn: async () => true,
        spawnFn: () => {
            spawnCount += 1;
            return createFakeChild(3001);
        },
    });
    const healthyStatus = await healthyManager.start();
    assert.equal(healthyStatus.state, "running");
    assert.equal(healthyStatus.url, "ws://127.0.0.1:4040/ws");
    assert.equal(spawnCount, 0);
    healthyManager.dispose();

    const conflictManager = new SyncServerManager({
        extensionPath: path.resolve(os.tmpdir(), "ruxel-conflict-ext"),
        getIsTrusted: () => true,
        probePortFn: async () => true,
        probeHealthFn: async () => false,
        spawnFn: () => {
            spawnCount += 1;
            return createFakeChild(3002);
        },
    });
    const conflictStatus = await conflictManager.start();
    assert.equal(conflictStatus.state, "error");
    assert.ok(conflictStatus.error?.includes("already in use"));
    assert.equal(spawnCount, 0);
    conflictManager.dispose();
});

test("buildWebviewCsp allows 1-click local sync server loopback connections without weakening script-src or frame-src", () => {
    const parseDirectives = (csp) =>
        Object.fromEntries(
            csp
                .split(";")
                .map((part) => part.trim())
                .filter(Boolean)
                .map((part) => {
                    const spaceIdx = part.indexOf(" ");
                    return [part.slice(0, spaceIdx), part.slice(spaceIdx + 1)];
                })
        );

    const scenarios = [
        { syncServerUrl: "ws://127.0.0.1:4040", localSyncServerUrl: "ws://127.0.0.1:4040/ws" },
        { syncServerUrl: "", localSyncServerUrl: "ws://127.0.0.1:4040/ws" },
        { syncServerUrl: "wss://team.example.com/ws", localSyncServerUrl: "ws://127.0.0.1:4040/ws" },
    ];

    for (const scenario of scenarios) {
        const csp = buildWebviewCsp("vscode-webview://ruxel-panel", "nonceLocal4040", scenario);
        const directives = parseDirectives(csp);
        assert.equal(directives["script-src"], "'nonce-nonceLocal4040' vscode-webview://ruxel-panel");
        assert.equal(directives["frame-src"].includes(":*"), false);
        for (const required of [
            "ws://127.0.0.1:4040",
            "ws://localhost:4040",
            "ws://127.0.0.1:*",
            "ws://localhost:*",
            "http://127.0.0.1:4040",
            "http://localhost:4040",
        ]) {
            assert.ok(
                directives["connect-src"].includes(required),
                `Expected connect-src to allow ${required} for scenario ${JSON.stringify(scenario)}`
            );
        }
        if (scenario.syncServerUrl === "wss://team.example.com/ws") {
            assert.ok(directives["connect-src"].includes("wss://team.example.com"));
        }
    }
});
