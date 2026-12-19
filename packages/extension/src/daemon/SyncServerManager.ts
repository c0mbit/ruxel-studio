import * as child_process from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as path from "path";
import type { SyncServerStatusPayload } from "@ruxel/shared-types";
import { type BinaryResolverOptions, resolveBinary } from "./BinaryResolver";

export type SyncServerStatus = SyncServerStatusPayload;

export interface SyncServerDisposable {
    dispose(): void;
}

export type SyncServerSpawnFn = (
    command: string,
    args: readonly string[],
    options: child_process.SpawnOptions
) => child_process.ChildProcess;

export interface SyncServerManagerOptions {
    readonly extensionPath: string;
    readonly host?: string;
    readonly port?: number;
    readonly readyTimeoutMs?: number;
    readonly probeIntervalMs?: number;
    readonly getIsTrusted: () => boolean;
    readonly getCustomBinaryPath?: () => string | undefined;
    readonly getWorkspaceFolders?: () => string[] | undefined;
    readonly getDbPath?: () => string | undefined;
    readonly log?: (message: string) => void;
    readonly resolveBinaryFn?: (
        baseName: string,
        options?: BinaryResolverOptions
    ) => string | null;
    readonly spawnFn?: SyncServerSpawnFn;
    readonly probePortFn?: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
    readonly probeHealthFn?: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
}

export function probeTcpPort(
    host: string,
    port: number,
    timeoutMs: number = 250
): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        let settled = false;

        const finish = (ok: boolean) => {
            if (settled) {
                return;
            }
            settled = true;
            socket.destroy();
            resolve(ok);
        };

        socket.setTimeout(timeoutMs);
        socket.once("connect", () => finish(true));
        socket.once("timeout", () => finish(false));
        socket.once("error", () => finish(false));
        socket.connect(port, host);
    });
}

export function probeSyncServerHealth(
    host: string,
    port: number,
    timeoutMs: number = 400
): Promise<boolean> {
    return new Promise((resolve) => {
        let settled = false;

        const finish = (ok: boolean) => {
            if (settled) {
                return;
            }
            settled = true;
            resolve(ok);
        };

        const req = http.get(
            {
                host,
                port,
                path: "/health",
                timeout: timeoutMs,
            },
            (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    finish(false);
                    return;
                }
                let body = "";
                res.setEncoding("utf-8");
                res.on("data", (chunk) => {
                    body += chunk;
                });
                res.on("end", () => {
                    try {
                        const parsed = JSON.parse(body) as {
                            readonly service?: unknown;
                            readonly status?: unknown;
                        };
                        finish(
                            parsed.service === "rux-sync-server" &&
                                parsed.status === "ok"
                        );
                    } catch {
                        finish(false);
                    }
                });
            }
        );

        req.on("timeout", () => {
            req.destroy();
            finish(false);
        });
        req.on("error", () => finish(false));
    });
}

function isAddressInUseError(text: string): boolean {
    return /eaddrinuse|address already in use|10048/i.test(text);
}

export class SyncServerManager implements SyncServerDisposable {
    private readonly host: string;
    private readonly port: number;
    private readonly url: string;
    private readonly readyTimeoutMs: number;
    private readonly probeIntervalMs: number;
    private readonly resolveBinaryFn: (
        baseName: string,
        options?: BinaryResolverOptions
    ) => string | null;
    private readonly spawnFn: SyncServerSpawnFn;
    private readonly probePortFn: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
    private readonly probeHealthFn: (host: string, port: number, timeoutMs: number) => Promise<boolean>;

    private status: SyncServerStatus;
    private child: child_process.ChildProcess | null = null;
    private startPromise: Promise<SyncServerStatus> | null = null;
    private isStopping: boolean = false;
    private isDisposed: boolean = false;
    private readonly listeners = new Set<(status: SyncServerStatus) => void>();

    constructor(private readonly options: SyncServerManagerOptions) {
        this.host = options.host ?? "127.0.0.1";
        this.port = options.port ?? 4040;
        this.url = `ws://${this.host}:${this.port}/ws`;
        this.readyTimeoutMs = options.readyTimeoutMs ?? 4000;
        this.probeIntervalMs = options.probeIntervalMs ?? 120;
        this.resolveBinaryFn = options.resolveBinaryFn ?? resolveBinary;
        this.spawnFn =
            options.spawnFn ??
            ((command, args, opts) => child_process.spawn(command, [...args], opts));
        this.probePortFn = options.probePortFn ?? probeTcpPort;
        this.probeHealthFn = options.probeHealthFn ?? probeSyncServerHealth;
        this.status = {
            state: "stopped",
            url: this.url,
        };
    }

    public getStatus(): SyncServerStatus {
        return this.status;
    }

    public onDidChangeStatus(
        listener: (status: SyncServerStatus) => void
    ): SyncServerDisposable {
        if (this.isDisposed) {
            return {
                dispose: () => undefined,
            };
        }
        this.listeners.add(listener);
        return {
            dispose: () => {
                this.listeners.delete(listener);
            },
        };
    }

    public resolveBinaryPath(): string | null {
        const isTrusted = this.options.getIsTrusted();
        const customConfigPath = isTrusted
            ? this.options.getCustomBinaryPath?.()
            : undefined;
        const workspaceFolders = isTrusted
            ? this.options.getWorkspaceFolders?.()
            : undefined;

        return this.resolveBinaryFn("rux-sync-server", {
            extensionPath: this.options.extensionPath,
            workspaceFolders,
            customConfigPath,
            isTrusted,
        });
    }

    public async start(): Promise<SyncServerStatus> {
        if (this.isDisposed) {
            return this.status;
        }

        if (!this.options.getIsTrusted()) {
            const errorMsg =
                "Local Sync Server is disabled in Restricted Mode. Trust this workspace to start rux-sync-server.";
            this.log(errorMsg);
            return this.updateStatus({
                state: "error",
                url: this.url,
                error: errorMsg,
            });
        }

        if (this.startPromise) {
            return this.startPromise;
        }

        const runStart = async (): Promise<SyncServerStatus> => {
            if (
                this.status.state === "running" &&
                ((this.child !== null && !this.child.killed) ||
                    (await this.probePortFn(this.host, this.port, 300)))
            ) {
                return this.status;
            }

            this.updateStatus({
                state: "starting",
                url: this.url,
            });

            const portOpen = await this.probePortFn(this.host, this.port, 300);
            if (portOpen) {
                const isRuxelServer = await this.probeHealthFn(
                    this.host,
                    this.port,
                    400
                );
                if (isRuxelServer) {
                    this.log(
                        `Detected existing rux-sync-server already listening on ${this.host}:${this.port}`
                    );
                    return this.updateStatus({
                        state: "running",
                        url: this.url,
                    });
                }
                const conflictMsg = `Port ${this.port} is already in use by another process. Stop the conflicting process or enter a custom sync server URL.`;
                this.log(conflictMsg);
                return this.updateStatus({
                    state: "error",
                    url: this.url,
                    error: conflictMsg,
                });
            }

            const binaryPath = this.resolveBinaryPath();
            if (!binaryPath) {
                const missingMsg =
                    "Could not locate the bundled rux-sync-server binary.";
                this.log(`ERROR: ${missingMsg}`);
                return this.updateStatus({
                    state: "error",
                    url: this.url,
                    error: missingMsg,
                });
            }

            const dbPath = this.options.getDbPath?.();
            if (dbPath) {
                try {
                    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
                } catch (err) {
                    const msg = err instanceof Error ? err.message : String(err);
                    this.log(`WARNING: Could not prepare DB directory: ${msg}`);
                }
            }

            this.log(`Starting rux-sync-server (${binaryPath}) on ${this.host}:${this.port}`);

            let spawned: child_process.ChildProcess;
            try {
                spawned = this.spawnFn(binaryPath, [], {
                    stdio: ["ignore", "pipe", "pipe"],
                    windowsHide: true,
                    env: {
                        ...process.env,
                        PORT: String(this.port),
                        ...(dbPath ? { DB_PATH: dbPath } : {}),
                    },
                });
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                this.log(`ERROR spawning rux-sync-server: ${msg}`);
                return this.updateStatus({
                    state: "error",
                    url: this.url,
                    error: `Failed to launch rux-sync-server: ${msg}`,
                });
            }

            this.child = spawned;
            let lastStderr = "";
            let spawnedExited = false;

            const logChunk = (prefix: string, chunk: Buffer | string) => {
                const lines = chunk
                    .toString()
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .filter((line) => line.length > 0);
                for (const line of lines) {
                    this.log(`${prefix}: ${line}`);
                }
            };

            spawned.stdout?.on("data", (chunk: Buffer | string) => {
                logChunk("stdout", chunk);
            });

            spawned.stderr?.on("data", (chunk: Buffer | string) => {
                const text = chunk.toString();
                if (text.trim().length > 0) {
                    lastStderr = text.trim().slice(-400);
                }
                logChunk("stderr", chunk);
            });

            spawned.on("error", (error: Error) => {
                if (this.child !== spawned) {
                    return;
                }
                spawnedExited = true;
                this.child = null;
                this.log(`Process error: ${error.message}`);
                this.updateStatus({
                    state: "error",
                    url: this.url,
                    error: `Sync server error: ${error.message}`,
                });
            });

            spawned.on("exit", (code: number | null, signal: string | null) => {
                if (this.child !== spawned) {
                    return;
                }
                spawnedExited = true;
                this.child = null;
                this.log(
                    `Process exited (code=${String(code)}, signal=${String(signal)})`
                );
                if (this.isStopping || this.isDisposed) {
                    this.updateStatus({
                        state: "stopped",
                        url: this.url,
                    });
                    return;
                }
                if (code === 0) {
                    this.updateStatus({
                        state: "stopped",
                        url: this.url,
                    });
                    return;
                }
                const errorMsg = isAddressInUseError(lastStderr)
                    ? `Port ${this.port} is already in use by another process. Stop the conflicting process or enter a custom sync server URL.`
                    : lastStderr
                    ? `rux-sync-server exited unexpectedly (code=${String(code)}, signal=${String(signal)}): ${lastStderr}`
                    : `rux-sync-server exited unexpectedly (code=${String(code)}, signal=${String(signal)})`;
                this.updateStatus({
                    state: "error",
                    url: this.url,
                    error: errorMsg,
                });
            });

            const deadline = Date.now() + this.readyTimeoutMs;
            while (Date.now() < deadline) {
                if (this.isDisposed || this.child !== spawned || spawnedExited) {
                    return this.status;
                }
                const ready = await this.probePortFn(this.host, this.port, 250);
                if (this.isDisposed || this.child !== spawned || spawnedExited) {
                    return this.status;
                }
                if (ready) {
                    this.log(
                        `rux-sync-server ready on ${this.url} (pid=${String(spawned.pid)})`
                    );
                    return this.updateStatus({
                        state: "running",
                        url: this.url,
                        pid: spawned.pid,
                    });
                }
                await new Promise((resolve) =>
                    setTimeout(resolve, this.probeIntervalMs)
                );
            }

            if (this.child === spawned && !this.isDisposed) {
                this.child = null;
                this.terminateChild(spawned);
                const timeoutMsg = `Timed out waiting for rux-sync-server to start on ${this.host}:${this.port}.`;
                this.log(`ERROR: ${timeoutMsg}`);
                return this.updateStatus({
                    state: "error",
                    url: this.url,
                    error: timeoutMsg,
                });
            }

            return this.status;
        };

        this.startPromise = runStart().finally(() => {
            this.startPromise = null;
        });
        return this.startPromise;
    }

    public stop(): SyncServerStatus {
        this.isStopping = true;
        const target = this.child;
        this.child = null;
        if (target) {
            this.log(`Stopping rux-sync-server (pid=${String(target.pid)})`);
            this.terminateChild(target);
        }
        const next = this.updateStatus({
            state: "stopped",
            url: this.url,
        });
        this.isStopping = false;
        return next;
    }

    public dispose(): void {
        if (this.isDisposed) {
            return;
        }
        this.isDisposed = true;
        this.stop();
        this.listeners.clear();
    }

    private terminateChild(target: child_process.ChildProcess): void {
        try {
            target.kill("SIGTERM");
        } catch {
            try {
                target.kill();
            } catch {
                return;
            }
        }
        if (target.pid) {
            const pid = target.pid;
            const forceKillTimer = setTimeout(() => {
                if (target.exitCode === null && target.signalCode === null) {
                    try {
                        process.kill(pid, "SIGKILL");
                    } catch {
                        return;
                    }
                }
            }, 300);
            forceKillTimer.unref?.();
        }
    }

    private log(message: string): void {
        this.options.log?.(message);
    }

    private updateStatus(next: SyncServerStatus): SyncServerStatus {
        const unchanged =
            this.status.state === next.state &&
            this.status.url === next.url &&
            this.status.pid === next.pid &&
            this.status.error === next.error;
        this.status = next;
        if (!unchanged && !this.isDisposed) {
            for (const listener of this.listeners) {
                listener(next);
            }
        }
        return next;
    }
}
