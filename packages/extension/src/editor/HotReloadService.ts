import * as child_process from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import type { HotReloadStatePayload } from "@ruxel/shared-types";
import {
    HotReloadController,
    type HotReloadWatcher,
    findCargoProjectRoot,
} from "./HotReloadManager";

export class HotReloadService implements vscode.Disposable {
    private readonly controller: HotReloadController;

    constructor(onStatusChange: (payload: HotReloadStatePayload) => void) {
        this.controller = new HotReloadController({
            isTrusted: () => vscode.workspace.isTrusted,
            findCargoRoot: (startDir) => findCargoProjectRoot(startDir),
            spawnProcess: (command, args, cwd) =>
                child_process.spawn(command, args, {
                    cwd,
                    stdio: ["ignore", "pipe", "pipe"],
                    windowsHide: true,
                }),
            watchDirectory: (dir, onFileChange): HotReloadWatcher => {
                const watchers: fs.FSWatcher[] = [];
                try {
                    watchers.push(
                        fs.watch(dir, { recursive: true }, (_event, filename) => {
                            if (typeof filename === "string") {
                                onFileChange(filename);
                            }
                        })
                    );
                } catch {
                    watchers.push(
                        fs.watch(dir, (_event, filename) => {
                            if (typeof filename === "string") {
                                onFileChange(filename);
                            }
                        })
                    );
                    const srcDir = path.join(dir, "src");
                    if (fs.existsSync(srcDir)) {
                        watchers.push(
                            fs.watch(srcDir, (_event, filename) => {
                                if (typeof filename === "string") {
                                    onFileChange(path.join("src", filename));
                                }
                            })
                        );
                    }
                }
                return {
                    close: () => {
                        for (const watcher of watchers) {
                            try {
                                watcher.close();
                            } catch {
                                continue;
                            }
                        }
                    },
                };
            },
            onStatusChange,
        });
    }

    public toggle(
        enabled: boolean,
        watchDir: string,
        mode: "check" | "run" = "check"
    ): void {
        this.controller.toggle(enabled, watchDir, mode);
    }

    public dispose(): void {
        this.controller.dispose();
    }
}
