import * as fs from "fs";
import * as path from "path";
import type { HotReloadStatePayload } from "@ruxel/shared-types";

export interface HotReloadProcessStream {
    on(event: "data", listener: (chunk: Buffer | string) => void): void;
}

export interface HotReloadProcess {
    readonly stdout?: HotReloadProcessStream | null;
    readonly stderr?: HotReloadProcessStream | null;
    on(event: "exit", listener: (code: number | null, signal: string | null) => void): void;
    on(event: "error", listener: (err: Error) => void): void;
    kill(signal?: NodeJS.Signals | number): boolean | void;
}

export interface HotReloadWatcher {
    close(): void;
}

export interface HotReloadControllerOptions {
    readonly isTrusted: () => boolean;
    readonly findCargoRoot: (startDir: string) => string | null;
    readonly spawnProcess: (
        command: string,
        args: string[],
        cwd: string
    ) => HotReloadProcess;
    readonly watchDirectory: (
        dir: string,
        onFileChange: (filename: string) => void
    ) => HotReloadWatcher;
    readonly onStatusChange: (payload: HotReloadStatePayload) => void;
    readonly debounceMs?: number;
}

export function findCargoProjectRoot(
    startDir: string,
    fileExists: (filePath: string) => boolean = fs.existsSync
): string | null {
    if (!startDir) {
        return null;
    }
    let current = path.resolve(startDir);
    while (true) {
        const manifestPath = path.join(current, "Cargo.toml");
        if (fileExists(manifestPath)) {
            return current;
        }
        const parent = path.dirname(current);
        if (parent === current) {
            return null;
        }
        current = parent;
    }
}

export function extractConciseCargoError(output: string): {
    summary: string;
    details: string;
} {
    const lines = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    const errorLines = lines.filter(
        (line) => line.includes("error") || line.includes("Error")
    );
    const picked = errorLines.length > 0 ? errorLines : lines;
    const summary = picked[0]?.slice(0, 140) || "Cargo build failed";
    const details = picked.slice(0, 8).join("\n").slice(0, 1200);
    return { summary, details };
}

export class HotReloadController {
    private enabled = false;
    private isDisposed = false;
    private activeRoot: string | null = null;
    private activeMode: "check" | "run" = "check";
    private activeWatcher: HotReloadWatcher | null = null;
    private activeProcess: HotReloadProcess | null = null;
    private debounceTimer: ReturnType<typeof setTimeout> | null = null;
    private runGeneration = 0;

    constructor(private readonly options: HotReloadControllerOptions) {}

    public isEnabled(): boolean {
        return this.enabled;
    }

    public toggle(
        enabled: boolean,
        watchDir: string,
        mode: "check" | "run" = "check"
    ): void {
        if (this.isDisposed) {
            return;
        }

        if (!enabled) {
            this.stopRunner(true);
            return;
        }

        if (!this.options.isTrusted()) {
            this.enabled = false;
            this.emit({
                enabled: false,
                status: "error",
                message:
                    "Hot-Reload is disabled in Restricted Mode. Trust this workspace to run Cargo.",
                timestamp: Date.now(),
            });
            return;
        }

        const cargoRoot = this.options.findCargoRoot(watchDir);
        if (!cargoRoot) {
            this.enabled = false;
            this.emit({
                enabled: false,
                status: "error",
                message: "No Cargo.toml found in document or parent directories.",
                timestamp: Date.now(),
            });
            return;
        }

        this.stopRunner(false);
        this.enabled = true;
        this.activeRoot = cargoRoot;
        this.activeMode = mode;

        try {
            this.activeWatcher = this.options.watchDirectory(
                cargoRoot,
                (filename) => {
                    this.handleFileChange(filename);
                }
            );
        } catch (err) {
            this.enabled = false;
            this.emit({
                enabled: false,
                status: "error",
                message:
                    err instanceof Error
                        ? `Failed to watch workspace: ${err.message}`
                        : "Failed to watch workspace",
                timestamp: Date.now(),
            });
            return;
        }

        this.triggerBuild();
    }

    public handleFileChange(filename: string): void {
        if (!this.enabled || this.isDisposed) {
            return;
        }
        const normalized = filename.replace(/\\/g, "/");
        if (
            !normalized.endsWith(".rs") ||
            /(^|\/)target(\/|$)/.test(normalized)
        ) {
            return;
        }

        if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
        }
        const delay = this.options.debounceMs ?? 350;
        this.debounceTimer = setTimeout(() => {
            this.debounceTimer = null;
            this.triggerBuild();
        }, delay);
    }

    private triggerBuild(): void {
        if (!this.enabled || this.isDisposed || !this.activeRoot) {
            return;
        }
        if (!this.options.isTrusted()) {
            this.stopRunner(false);
            this.emit({
                enabled: false,
                status: "error",
                message:
                    "Hot-Reload halted because workspace trust was revoked.",
                timestamp: Date.now(),
            });
            return;
        }

        this.killActiveProcess();
        const generation = ++this.runGeneration;
        const args =
            this.activeMode === "run"
                ? ["run"]
                : ["check", "--message-format=short"];

        this.emit({
            enabled: true,
            status: "compiling",
            message: `Running cargo ${args[0]}...`,
            timestamp: Date.now(),
        });

        let proc: HotReloadProcess;
        try {
            proc = this.options.spawnProcess("cargo", args, this.activeRoot);
        } catch (err) {
            this.emit({
                enabled: true,
                status: "error",
                message:
                    err instanceof Error ? err.message : "Failed to spawn cargo",
                timestamp: Date.now(),
            });
            return;
        }

        this.activeProcess = proc;
        let outputBuffer = "";

        const appendChunk = (chunk: Buffer | string) => {
            outputBuffer += typeof chunk === "string" ? chunk : chunk.toString("utf-8");
            if (outputBuffer.length > 16384) {
                outputBuffer = outputBuffer.slice(-16384);
            }
        };

        proc.stdout?.on("data", appendChunk);
        proc.stderr?.on("data", appendChunk);

        proc.on("error", (err) => {
            if (
                this.isDisposed ||
                !this.enabled ||
                generation !== this.runGeneration
            ) {
                return;
            }
            this.activeProcess = null;
            this.emit({
                enabled: true,
                status: "error",
                message: err.message,
                timestamp: Date.now(),
            });
        });

        proc.on("exit", (code) => {
            if (
                this.isDisposed ||
                !this.enabled ||
                generation !== this.runGeneration
            ) {
                return;
            }
            this.activeProcess = null;
            if (code === 0) {
                this.emit({
                    enabled: true,
                    status: "running",
                    message:
                        this.activeMode === "run"
                            ? "Cargo run exited cleanly"
                            : "Cargo check passed",
                    timestamp: Date.now(),
                });
            } else {
                const { summary, details } =
                    extractConciseCargoError(outputBuffer);
                this.emit({
                    enabled: true,
                    status: "error",
                    message: summary,
                    errorOutput: details,
                    timestamp: Date.now(),
                });
            }
        });
    }

    private killActiveProcess(): void {
        if (this.activeProcess) {
            try {
                this.activeProcess.kill();
            } catch {
                void 0;
            }
            this.activeProcess = null;
        }
    }

    private stopRunner(emitIdle: boolean): void {
        this.enabled = false;
        this.runGeneration += 1;
        this.activeRoot = null;

        if (this.debounceTimer) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }

        if (this.activeWatcher) {
            try {
                this.activeWatcher.close();
            } catch {
                void 0;
            }
            this.activeWatcher = null;
        }

        this.killActiveProcess();

        if (emitIdle && !this.isDisposed) {
            this.emit({
                enabled: false,
                status: "idle",
                message: "Hot-Reload idle",
                timestamp: Date.now(),
            });
        }
    }

    private emit(payload: HotReloadStatePayload): void {
        this.options.onStatusChange(payload);
    }

    public dispose(): void {
        if (this.isDisposed) {
            return;
        }
        this.stopRunner(false);
        this.isDisposed = true;
    }
}
