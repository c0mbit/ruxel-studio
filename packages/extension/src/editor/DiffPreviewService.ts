import * as fs from "fs";
import * as path from "path";
import type { ProposedFileDiff, TargetFramework } from "@ruxel/shared-types";
import { isPathContainedInRoots } from "./AssetResolver";

export interface PendingDiffSession {
    readonly previewId: string;
    readonly outputDir: string;
    readonly ruxPath?: string;
    readonly targetFramework?: TargetFramework;
    readonly files: readonly ProposedFileDiff[];
    readonly allowedRoots: readonly string[];
    readonly createdAt: number;
}

export interface DiffApplyResult {
    readonly applied: boolean;
    readonly writtenPaths: readonly string[];
    readonly error?: string;
}

export class DiffPreviewCoordinator {
    private readonly sessions = new Map<string, PendingDiffSession>();

    public registerSession(params: {
        readonly previewId: string;
        readonly outputDir: string;
        readonly ruxPath?: string;
        readonly targetFramework?: TargetFramework;
        readonly files: readonly ProposedFileDiff[];
        readonly allowedRoots: readonly string[];
    }): PendingDiffSession {
        const changedFiles = params.files.filter((f) => f.has_changes);
        const session: PendingDiffSession = {
            previewId: params.previewId,
            outputDir: params.outputDir,
            ruxPath: params.ruxPath,
            targetFramework: params.targetFramework,
            files: changedFiles,
            allowedRoots: params.allowedRoots,
            createdAt: Date.now(),
        };
        this.sessions.set(session.previewId, session);
        return session;
    }

    public getSession(previewId: string): PendingDiffSession | undefined {
        return this.sessions.get(previewId);
    }

    public listSessions(): readonly PendingDiffSession[] {
        return Array.from(this.sessions.values());
    }

    public discardSession(previewId: string): boolean {
        return this.sessions.delete(previewId);
    }

    public async applySession(previewId: string): Promise<DiffApplyResult> {
        const session = this.sessions.get(previewId);
        if (!session) {
            return {
                applied: false,
                writtenPaths: [],
                error: `Diff preview session '${previewId}' not found or already resolved.`,
            };
        }

        const writtenPaths: string[] = [];
        try {
            for (const file of session.files) {
                const resolvedPath = path.resolve(file.path);
                if (!isPathContainedInRoots(resolvedPath, session.allowedRoots)) {
                    return {
                        applied: false,
                        writtenPaths,
                        error: `Refusing to write outside allowed workspace roots: ${resolvedPath}`,
                    };
                }
                const existsNow = fs.existsSync(resolvedPath);
                if (existsNow) {
                    const currentDiskContent = await fs.promises.readFile(resolvedPath, "utf-8");
                    if (currentDiskContent !== file.original_content) {
                        this.sessions.delete(previewId);
                        return {
                            applied: false,
                            writtenPaths,
                            error: `External modification detected in ${file.relative_path}; diff preview was cancelled to avoid overwriting changes.`,
                        };
                    }
                } else if (file.original_content.length > 0) {
                    this.sessions.delete(previewId);
                    return {
                        applied: false,
                        writtenPaths,
                        error: `External deletion detected for ${file.relative_path}; diff preview was cancelled to avoid overwriting changes.`,
                    };
                }
            }

            for (const file of session.files) {
                const resolvedPath = path.resolve(file.path);
                const parentDir = path.dirname(resolvedPath);
                if (!fs.existsSync(parentDir)) {
                    await fs.promises.mkdir(parentDir, { recursive: true });
                }
                await fs.promises.writeFile(resolvedPath, file.proposed_content, "utf-8");
                writtenPaths.push(resolvedPath);
            }

            this.sessions.delete(previewId);
            return { applied: true, writtenPaths };
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return { applied: false, writtenPaths, error: msg };
        }
    }

    public clear(): void {
        this.sessions.clear();
    }
}
